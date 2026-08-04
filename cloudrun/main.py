from __future__ import annotations

import hmac
import os
import re
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Literal

import praw
import prawcore
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, field_validator

app = FastAPI(title="Reddit Comment Search API", version="1.0.0")

SUBREDDIT_PATTERN = re.compile(r"^[A-Za-z0-9_]{2,21}$")
MatchMode = Literal["phrase", "any", "all"]


class SearchRequest(BaseModel):
    subreddit: str = Field(min_length=2, max_length=64)
    keyword: str = Field(min_length=1, max_length=200)
    match_mode: MatchMode = "phrase"
    limit: int = Field(default=500, ge=1, le=1000)
    minimum_score: int = Field(default=0, ge=-100_000, le=10_000_000)

    @field_validator("subreddit")
    @classmethod
    def normalize_subreddit(cls, value: str) -> str:
        normalized = value.strip()
        normalized = re.sub(
            r"^https?://(?:www\.)?reddit\.com/r/",
            "",
            normalized,
            flags=re.IGNORECASE,
        )
        normalized = re.sub(r"^r/", "", normalized, flags=re.IGNORECASE)
        normalized = normalized.split("/", 1)[0]

        if not SUBREDDIT_PATTERN.fullmatch(normalized):
            raise ValueError(
                "Use a valid subreddit name without r/. "
                "Only letters, numbers, and underscores are allowed."
            )

        return normalized

    @field_validator("keyword")
    @classmethod
    def normalize_keyword(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Keyword cannot be empty.")
        return normalized


def get_required_environment(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Required environment variable {name} is missing.")
    return value


def create_reddit_client() -> praw.Reddit:
    client = praw.Reddit(
        client_id=get_required_environment("REDDIT_CLIENT_ID"),
        client_secret=get_required_environment("REDDIT_CLIENT_SECRET"),
        user_agent=get_required_environment("REDDIT_USER_AGENT"),
        check_for_async=False,
    )
    client.read_only = True
    return client


def text_matches(text: str, keyword: str, mode: MatchMode) -> bool:
    normalized_text = text.casefold()
    normalized_keyword = keyword.casefold().strip()

    if mode == "phrase":
        return normalized_keyword in normalized_text

    terms = list(dict.fromkeys(normalized_keyword.split()))
    if not terms:
        return False

    if mode == "all":
        return all(term in normalized_text for term in terms)

    return any(term in normalized_text for term in terms)


def iso_timestamp(unix_timestamp: float) -> str:
    return datetime.fromtimestamp(
        unix_timestamp,
        tz=timezone.utc,
    ).isoformat()


def require_api_token(authorization: str | None) -> None:
    expected_token = get_required_environment("SEARCH_API_TOKEN")
    expected_header = f"Bearer {expected_token}"

    if not authorization or not hmac.compare_digest(
        authorization,
        expected_header,
    ):
        raise HTTPException(status_code=401, detail="Unauthorized.")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/comments/search")
def search_comments(
    request: SearchRequest,
    authorization: str | None = Header(default=None),
) -> dict[str, object]:
    require_api_token(authorization)

    reddit = create_reddit_client()
    scanned_comment_count = 0
    scanned_post_ids: set[str] = set()
    grouped_posts: OrderedDict[str, dict[str, object]] = OrderedDict()

    try:
        subreddit = reddit.subreddit(request.subreddit)

        for comment in subreddit.comments(limit=request.limit):
            scanned_comment_count += 1

            post_id = str(comment.link_id).removeprefix("t3_")
            scanned_post_ids.add(post_id)

            body = (comment.body or "").strip()
            if not body or body in {"[deleted]", "[removed]"}:
                continue

            if int(comment.score) < request.minimum_score:
                continue

            if not text_matches(body, request.keyword, request.match_mode):
                continue

            submission = comment.submission

            if post_id not in grouped_posts:
                grouped_posts[post_id] = {
                    "id": post_id,
                    "title": submission.title,
                    "permalink": f"https://www.reddit.com{submission.permalink}",
                    "comments": [],
                }

            author = str(comment.author) if comment.author else "[deleted]"
            grouped_posts[post_id]["comments"].append(
                {
                    "id": comment.id,
                    "parentId": comment.parent_id,
                    "body": body,
                    "author": author,
                    "score": int(comment.score),
                    "createdAt": iso_timestamp(float(comment.created_utc)),
                    "permalink": f"https://www.reddit.com{comment.permalink}",
                }
            )

    except prawcore.exceptions.Forbidden as exc:
        raise HTTPException(
            status_code=403,
            detail=(
                f"Reddit denied access to r/{request.subreddit}. "
                "The subreddit may be private, quarantined, or restricted."
            ),
        ) from exc
    except prawcore.exceptions.NotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=f"r/{request.subreddit} was not found.",
        ) from exc
    except prawcore.exceptions.ResponseException as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Reddit API authentication failed: {exc}",
        ) from exc
    except prawcore.exceptions.PrawcoreException as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Reddit API request failed: {exc}",
        ) from exc

    posts = list(grouped_posts.values())
    matching_comment_count = sum(
        len(post["comments"]) for post in posts
    )

    return {
        "type": "research",
        "subreddit": request.subreddit,
        "keyword": request.keyword,
        "matchMode": request.match_mode,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "scannedPostCount": len(scanned_post_ids),
        "scannedCommentCount": scanned_comment_count,
        "matchingPostCount": len(posts),
        "matchingCommentCount": matching_comment_count,
        "posts": posts,
    }
