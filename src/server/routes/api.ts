import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import type {
  CommentSort,
  ErrorResponse,
  InitResponse,
  MatchMode,
  PostSort,
  ResearchComment,
  ResearchPost,
  ResearchRequest,
  ResearchResponse,
  SentimentSummary,
  TermCount,
  Timeframe,
} from '../../shared/api';

export const api = new Hono();

const MAX_POSTS = 15;
const MAX_COMMENTS_PER_POST = 100;

const STOP_WORDS = new Set([
  'about',
  'after',
  'again',
  'also',
  'because',
  'been',
  'before',
  'being',
  'between',
  'could',
  'does',
  'doing',
  'from',
  'have',
  'having',
  'into',
  'just',
  'like',
  'more',
  'most',
  'much',
  'only',
  'other',
  'really',
  'should',
  'some',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'thing',
  'this',
  'those',
  'through',
  'very',
  'want',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'will',
  'with',
  'would',
  'your',
]);

const POSITIVE_WORDS = new Set([
  'amazing',
  'awesome',
  'best',
  'better',
  'easy',
  'excellent',
  'favorite',
  'good',
  'great',
  'helpful',
  'improved',
  'love',
  'perfect',
  'recommend',
  'reliable',
  'useful',
  'works',
]);

const NEGATIVE_WORDS = new Set([
  'awful',
  'bad',
  'broken',
  'confusing',
  'difficult',
  'disappointing',
  'expensive',
  'failed',
  'frustrating',
  'hate',
  'issue',
  'problem',
  'slow',
  'terrible',
  'unreliable',
  'useless',
  'worse',
  'worst',
]);

function clampInteger(
  value: unknown,
  minimum: number,
  maximum: number,
  fallback: number
): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.min(maximum, Math.max(minimum, Math.floor(parsed)));
}

function normalizeSubreddit(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^https?:\/\/(www\.)?reddit\.com\/r\//i, '')
    .replace(/^r\//i, '')
    .replace(/\/.*$/, '');
}

function validateSubreddit(value: string): string {
  if (!value) {
    throw new Error('Enter a subreddit name.');
  }

  if (!/^[A-Za-z0-9_]{2,21}$/.test(value)) {
    throw new Error(
      'Enter a valid subreddit name without r/. Use only letters, numbers, and underscores.'
    );
  }

  return value;
}

function normalizeKeyword(value: unknown): string {
  return String(value ?? '').trim().slice(0, 200);
}

function isPostSort(value: unknown): value is PostSort {
  return ['hot', 'new', 'top', 'rising', 'controversial'].includes(
    String(value)
  );
}

function isTimeframe(value: unknown): value is Timeframe {
  return ['hour', 'day', 'week', 'month', 'year', 'all'].includes(
    String(value)
  );
}

function isCommentSort(value: unknown): value is CommentSort {
  return [
    'confidence',
    'top',
    'new',
    'controversial',
    'old',
    'random',
    'qa',
    'live',
  ].includes(String(value));
}

function isMatchMode(value: unknown): value is MatchMode {
  return ['phrase', 'any', 'all'].includes(String(value));
}

function normalizeRequest(
  body: Partial<ResearchRequest>
): ResearchRequest {
  const subreddit = validateSubreddit(
    normalizeSubreddit(body.subreddit)
  );
  const keyword = normalizeKeyword(body.keyword);

  if (!keyword) {
    throw new Error('Enter a keyword or phrase to search for.');
  }

  return {
    subreddit,
    keyword,
    matchMode: isMatchMode(body.matchMode)
      ? body.matchMode
      : 'phrase',
    sort: isPostSort(body.sort) ? body.sort : 'new',
    timeframe: isTimeframe(body.timeframe)
      ? body.timeframe
      : 'month',
    commentSort: isCommentSort(body.commentSort)
      ? body.commentSort
      : 'new',
    postLimit: clampInteger(body.postLimit, 1, MAX_POSTS, 10),
    commentsPerPost: clampInteger(
      body.commentsPerPost,
      1,
      MAX_COMMENTS_PER_POST,
      100
    ),
    minimumCommentScore: clampInteger(
      body.minimumCommentScore,
      -10000,
      1000000,
      0
    ),
    includeReplies: body.includeReplies ?? true,
  };
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? [];
}

function matchesKeyword(
  text: string,
  keyword: string,
  matchMode: MatchMode
): boolean {
  const normalizedText = text.toLocaleLowerCase();
  const normalizedKeyword = keyword.toLocaleLowerCase();

  if (matchMode === 'phrase') {
    return normalizedText.includes(normalizedKeyword);
  }

  const terms = [
    ...new Set(
      normalizedKeyword
        .split(/\s+/)
        .map((term) => term.trim())
        .filter(Boolean)
    ),
  ];

  if (terms.length === 0) {
    return false;
  }

  if (matchMode === 'all') {
    return terms.every((term) => normalizedText.includes(term));
  }

  return terms.some((term) => normalizedText.includes(term));
}

function getTopTerms(
  texts: string[],
  maximumTerms = 30
): TermCount[] {
  const counts = new Map<string, number>();

  for (const text of texts) {
    for (const term of tokenize(text)) {
      if (STOP_WORDS.has(term)) {
        continue;
      }

      counts.set(term, (counts.get(term) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([term, count]) => ({ term, count }))
    .sort(
      (a, b) =>
        b.count - a.count || a.term.localeCompare(b.term)
    )
    .slice(0, maximumTerms);
}

function getSentiment(texts: string[]): SentimentSummary {
  const summary: SentimentSummary = {
    positive: 0,
    neutral: 0,
    negative: 0,
  };

  for (const text of texts) {
    let score = 0;

    for (const term of tokenize(text)) {
      if (POSITIVE_WORDS.has(term)) {
        score += 1;
      }

      if (NEGATIVE_WORDS.has(term)) {
        score -= 1;
      }
    }

    if (score > 0) {
      summary.positive += 1;
    } else if (score < 0) {
      summary.negative += 1;
    } else {
      summary.neutral += 1;
    }
  }

  return summary;
}

async function getPosts(
  subredditName: string,
  request: ResearchRequest
) {
  const options = {
    subredditName,
    limit: request.postLimit,
    pageSize: Math.min(request.postLimit, 100),
  };

  switch (request.sort) {
    case 'hot':
      return reddit.getHotPosts(options).all();

    case 'top':
      return reddit
        .getTopPosts({
          ...options,
          timeframe: request.timeframe,
        })
        .all();

    case 'rising':
      return reddit.getRisingPosts(options).all();

    case 'controversial':
      return reddit
        .getControversialPosts({
          ...options,
          timeframe: request.timeframe,
        })
        .all();

    case 'new':
    default:
      return reddit.getNewPosts(options).all();
  }
}

api.get('/init', async (c) => {
  const { subredditName } = context;

  if (!subredditName) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'The current subreddit is missing from Devvit context.',
      },
      400
    );
  }

  try {
    const username = await reddit.getCurrentUsername();

    return c.json<InitResponse>({
      type: 'init',
      subreddit: subredditName,
      username: username ?? 'anonymous',
    });
  } catch (error) {
    console.error('API init failed:', error);

    return c.json<ErrorResponse>(
      {
        status: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Initialization failed.',
      },
      500
    );
  }
});

api.post('/research', async (c) => {
  try {
    const body = await c.req.json<Partial<ResearchRequest>>();
    const request = normalizeRequest(body);
    const sourcePosts = await getPosts(request.subreddit, request);

    let scannedCommentCount = 0;

    const scannedPosts = await Promise.all(
      sourcePosts.map(async (post): Promise<ResearchPost> => {
        const sourceComments = await reddit
          .getComments({
            postId: post.id,
            limit: request.commentsPerPost,
            pageSize: Math.min(request.commentsPerPost, 100),
            sort: request.commentSort,
            depth: request.includeReplies ? 8 : 1,
          })
          .all();

        const usableComments = sourceComments.filter((comment) => {
          const bodyText = comment.body.trim();

          if (
            !bodyText ||
            bodyText === '[deleted]' ||
            bodyText === '[removed]'
          ) {
            return false;
          }

          if (comment.score < request.minimumCommentScore) {
            return false;
          }

          if (
            !request.includeReplies &&
            comment.parentId !== post.id
          ) {
            return false;
          }

          return true;
        });

        scannedCommentCount += usableComments.length;

        const matchingComments: ResearchComment[] = usableComments
          .filter((comment) =>
            matchesKeyword(
              comment.body,
              request.keyword,
              request.matchMode
            )
          )
          .map((comment) => ({
            id: comment.id,
            parentId: comment.parentId,
            body: comment.body,
            author: comment.authorName || '[deleted]',
            score: comment.score,
            createdAt: comment.createdAt.toISOString(),
            permalink: comment.permalink,
          }));

        return {
          id: post.id,
          title: post.title,
          body: post.body ?? '',
          author: post.authorName || '[deleted]',
          score: post.score,
          commentCount: post.numberOfComments,
          createdAt: post.createdAt.toISOString(),
          permalink: post.permalink,
          comments: matchingComments,
        };
      })
    );

    const matchingPosts = scannedPosts.filter(
      (post) => post.comments.length > 0
    );

    const matchingCommentTexts = matchingPosts.flatMap((post) =>
      post.comments.map((comment) => comment.body)
    );

    return c.json<ResearchResponse>({
      type: 'research',
      subreddit: request.subreddit,
      keyword: request.keyword,
      matchMode: request.matchMode,
      generatedAt: new Date().toISOString(),
      scannedPostCount: sourcePosts.length,
      scannedCommentCount,
      matchingPostCount: matchingPosts.length,
      matchingCommentCount: matchingCommentTexts.length,
      posts: matchingPosts,
      topTerms: getTopTerms(matchingCommentTexts),
      sentiment: getSentiment(matchingCommentTexts),
    });
  } catch (error) {
    console.error('Keyword research request failed:', error);

    return c.json<ErrorResponse>(
      {
        status: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'The keyword research request failed.',
      },
      500
    );
  }
});
