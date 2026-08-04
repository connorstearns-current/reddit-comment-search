import './index.css';

import { navigateTo } from '@devvit/web/client';
import {
  type FormEvent,
  type ReactNode,
  StrictMode,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { createRoot } from 'react-dom/client';
import type {
  ErrorResponse,
  InitResponse,
  ResearchRequest,
  ResearchResponse,
} from '../shared/api';

const DEFAULT_REQUEST: ResearchRequest = {
  subreddit: '',
  keyword: '',
  matchMode: 'phrase',
  sort: 'new',
  timeframe: 'month',
  commentSort: 'new',
  postLimit: 10,
  commentsPerPost: 100,
  minimumCommentScore: 0,
  includeReplies: true,
};

function toRedditUrl(permalink: string): string {
  if (/^https?:\/\//i.test(permalink)) {
    return permalink;
  }

  return `https://www.reddit.com${
    permalink.startsWith('/') ? '' : '/'
  }${permalink}`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? '');

  if (
    text.includes(',') ||
    text.includes('"') ||
    text.includes('\n')
  ) {
    return `"${text.replaceAll('"', '""')}"`;
  }

  return text;
}

function downloadFile(
  filename: string,
  content: string,
  type: string
): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function makeCsv(data: ResearchResponse): string {
  const rows: string[][] = [
    [
      'subreddit',
      'keyword',
      'match_mode',
      'generated_at',
      'post_id',
      'post_title',
      'post_author',
      'post_score',
      'post_created_at',
      'post_permalink',
      'comment_id',
      'comment_parent_id',
      'comment_author',
      'comment_score',
      'comment_created_at',
      'comment_body',
      'comment_permalink',
    ],
  ];

  for (const post of data.posts) {
    for (const comment of post.comments) {
      rows.push([
        data.subreddit,
        data.keyword,
        data.matchMode,
        data.generatedAt,
        post.id,
        post.title,
        post.author,
        String(post.score),
        post.createdAt,
        post.permalink,
        comment.id,
        comment.parentId,
        comment.author,
        String(comment.score),
        comment.createdAt,
        comment.body,
        comment.permalink,
      ]);
    }
  }

  return rows
    .map((row) => row.map(escapeCsv).join(','))
    .join('\n');
}

function makeAiText(data: ResearchResponse): string {
  const lines = [
    'REDDIT KEYWORD COMMENT DATASET',
    `Subreddit: r/${data.subreddit}`,
    `Keyword: ${data.keyword}`,
    `Match mode: ${data.matchMode}`,
    `Generated: ${data.generatedAt}`,
    `Posts scanned: ${data.scannedPostCount}`,
    `Comments scanned: ${data.scannedCommentCount}`,
    `Matching comments: ${data.matchingCommentCount}`,
    '',
    'Suggested analysis:',
    '- Summarize how people discuss the keyword.',
    '- Identify recurring pain points, needs, and recommendations.',
    '- Count recurring themes and audience-specific phrases.',
    '- Separate positive, neutral, and negative opinions.',
    '- Identify useful quotes while preserving source links.',
    '',
    'MATCHING COMMENTS',
    '',
  ];

  for (const post of data.posts) {
    lines.push(`POST: ${post.title}`);
    lines.push(`POST URL: ${toRedditUrl(post.permalink)}`);
    lines.push('');

    for (const comment of post.comments) {
      lines.push(
        `COMMENT (${comment.score} points): ${comment.body}`
      );
      lines.push(
        `COMMENT URL: ${toRedditUrl(comment.permalink)}`
      );
      lines.push('');
    }

    lines.push('='.repeat(72));
    lines.push('');
  }

  return lines.join('\n');
}

function highlightKeyword(
  text: string,
  keyword: string
): ReactNode {
  const phrase = keyword.trim();

  if (!phrase) {
    return text;
  }

  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));

  return parts.map((part, index) =>
    part.toLocaleLowerCase() === phrase.toLocaleLowerCase() ? (
      <mark key={`${part}-${index}`}>{part}</mark>
    ) : (
      part
    )
  );
}

export const App = () => {
  const [request, setRequest] =
    useState<ResearchRequest>(DEFAULT_REQUEST);
  const [init, setInit] = useState<InitResponse | null>(null);
  const [results, setResults] =
    useState<ResearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [initLoading, setInitLoading] = useState(true);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch('/api/init');
        const payload = (await response.json()) as
          | InitResponse
          | ErrorResponse;

        if (!response.ok || 'status' in payload) {
          throw new Error(
            'message' in payload
              ? payload.message
              : 'Initialization failed.'
          );
        }

        setInit(payload);
        setRequest((current) => ({
          ...current,
          subreddit: current.subreddit || payload.subreddit,
        }));
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : 'Initialization failed.'
        );
      } finally {
        setInitLoading(false);
      }
    };

    void load();
  }, []);

  const sentimentTotal = useMemo(() => {
    if (!results) {
      return 0;
    }

    return (
      results.sentiment.positive +
      results.sentiment.neutral +
      results.sentiment.negative
    );
  }, [results]);

  const runResearch = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setCopyStatus('');
    setResults(null);

    try {
      const response = await fetch('/api/research', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      });

      const payload = (await response.json()) as
        | ResearchResponse
        | ErrorResponse;

      if (!response.ok || 'status' in payload) {
        throw new Error(
          'message' in payload
            ? payload.message
            : 'Keyword search failed.'
        );
      }

      setResults(payload);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Keyword search failed.'
      );
    } finally {
      setLoading(false);
    }
  };

  const copyAiText = async () => {
    if (!results) {
      return;
    }

    try {
      await navigator.clipboard.writeText(makeAiText(results));
      setCopyStatus('Copied AI-ready text.');
    } catch {
      setCopyStatus(
        'Clipboard access was blocked. Use the text download instead.'
      );
    }
  };

  return (
    <main className="app-shell">
      <header className="page-header">
        <div>
          <div className="eyebrow">Comment keyword research</div>
          <h1>Search Reddit Comments</h1>
          <p>
            Choose a public subreddit, scan its selected posts, and
            return only comments matching your keyword.
          </p>
        </div>

        {init && (
          <div className="user-pill">u/{init.username}</div>
        )}
      </header>

      <section className="panel">
        <form className="research-form" onSubmit={runResearch}>
          <div className="field">
            <label htmlFor="subreddit">Subreddit</label>
            <input
              id="subreddit"
              type="text"
              placeholder="marketing"
              value={request.subreddit}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  subreddit: event.target.value,
                }))
              }
            />
          </div>

          <div className="field">
            <label htmlFor="keyword">Keyword or phrase</label>
            <input
              id="keyword"
              type="text"
              placeholder="attribution"
              value={request.keyword}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  keyword: event.target.value,
                }))
              }
            />
          </div>

          <div className="field">
            <label htmlFor="matchMode">Match mode</label>
            <select
              id="matchMode"
              value={request.matchMode}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  matchMode: event.target
                    .value as ResearchRequest['matchMode'],
                }))
              }
            >
              <option value="phrase">Exact phrase contains</option>
              <option value="any">Contains any word</option>
              <option value="all">Contains all words</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="sort">Posts to scan</label>
            <select
              id="sort"
              value={request.sort}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  sort: event.target
                    .value as ResearchRequest['sort'],
                }))
              }
            >
              <option value="new">Newest posts</option>
              <option value="hot">Hot posts</option>
              <option value="top">Top posts</option>
              <option value="rising">Rising posts</option>
              <option value="controversial">
                Controversial posts
              </option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="timeframe">Post timeframe</label>
            <select
              id="timeframe"
              value={request.timeframe}
              disabled={
                request.sort !== 'top' &&
                request.sort !== 'controversial'
              }
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  timeframe: event.target
                    .value as ResearchRequest['timeframe'],
                }))
              }
            >
              <option value="hour">Past hour</option>
              <option value="day">Past day</option>
              <option value="week">Past week</option>
              <option value="month">Past month</option>
              <option value="year">Past year</option>
              <option value="all">All time</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="commentSort">Comments to scan first</label>
            <select
              id="commentSort"
              value={request.commentSort}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  commentSort: event.target
                    .value as ResearchRequest['commentSort'],
                }))
              }
            >
              <option value="new">Newest</option>
              <option value="top">Top</option>
              <option value="confidence">Best</option>
              <option value="controversial">
                Controversial
              </option>
              <option value="old">Oldest</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="postLimit">Number of posts scanned</label>
            <input
              id="postLimit"
              type="number"
              min="1"
              max="15"
              value={request.postLimit}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  postLimit: Number(event.target.value),
                }))
              }
            />
          </div>

          <div className="field">
            <label htmlFor="commentsPerPost">
              Comments scanned per post
            </label>
            <input
              id="commentsPerPost"
              type="number"
              min="1"
              max="100"
              value={request.commentsPerPost}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  commentsPerPost: Number(event.target.value),
                }))
              }
            />
          </div>

          <div className="field">
            <label htmlFor="minimumCommentScore">
              Minimum comment score
            </label>
            <input
              id="minimumCommentScore"
              type="number"
              value={request.minimumCommentScore}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  minimumCommentScore: Number(
                    event.target.value
                  ),
                }))
              }
            />
          </div>

          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={request.includeReplies}
              onChange={(event) =>
                setRequest((current) => ({
                  ...current,
                  includeReplies: event.target.checked,
                }))
              }
            />
            Include nested replies
          </label>

          <button
            className="primary-button form-submit"
            type="submit"
            disabled={
              loading ||
              initLoading ||
              !request.subreddit.trim() ||
              !request.keyword.trim()
            }
          >
            {loading
              ? 'Scanning comments…'
              : 'Search matching comments'}
          </button>
        </form>

        <p className="form-note">
          This searches the comments actually scanned—not the
          subreddit&apos;s complete historical archive. Increase the
          post and comment limits to broaden coverage.
        </p>
      </section>

      {error && <div className="error-banner">{error}</div>}

      {results && (
        <>
          <section className="metric-grid">
            <article className="metric-card">
              <span>Posts scanned</span>
              <strong>{results.scannedPostCount}</strong>
            </article>
            <article className="metric-card">
              <span>Comments scanned</span>
              <strong>{results.scannedCommentCount}</strong>
            </article>
            <article className="metric-card">
              <span>Matching comments</span>
              <strong>{results.matchingCommentCount}</strong>
            </article>
          </section>

          <section className="panel">
            <div className="section-heading">
              <div>
                <h2>
                  “{results.keyword}” in r/{results.subreddit}
                </h2>
                <p>
                  {results.matchingCommentCount} matching comments
                  across {results.matchingPostCount} posts. Generated{' '}
                  {formatDate(results.generatedAt)}.
                </p>
              </div>

              <div className="button-row">
                <button
                  className="secondary-button"
                  onClick={() =>
                    downloadFile(
                      `r-${results.subreddit}-${results.keyword}-comments.csv`,
                      makeCsv(results),
                      'text/csv;charset=utf-8'
                    )
                  }
                >
                  Download CSV
                </button>
                <button
                  className="secondary-button"
                  onClick={() =>
                    downloadFile(
                      `r-${results.subreddit}-${results.keyword}-comments.json`,
                      JSON.stringify(results, null, 2),
                      'application/json;charset=utf-8'
                    )
                  }
                >
                  Download JSON
                </button>
                <button
                  className="secondary-button"
                  onClick={() =>
                    downloadFile(
                      `r-${results.subreddit}-${results.keyword}-ai-ready.txt`,
                      makeAiText(results),
                      'text/plain;charset=utf-8'
                    )
                  }
                >
                  Download text
                </button>
                <button
                  className="secondary-button"
                  onClick={copyAiText}
                >
                  Copy AI-ready text
                </button>
              </div>
            </div>

            {copyStatus && (
              <p className="status-message">{copyStatus}</p>
            )}
          </section>

          {results.matchingCommentCount === 0 ? (
            <section className="panel">
              <h2>No matching comments found</h2>
              <p className="form-note">
                Try scanning more posts, increasing comments per post,
                selecting a different post listing, lowering the score
                filter, or using “contains any word.”
              </p>
            </section>
          ) : (
            <>
              <div className="insight-grid">
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>Terms used in matching comments</h2>
                      <p>
                        Frequency counts are calculated only from the
                        comments that matched your keyword.
                      </p>
                    </div>
                  </div>

                  <div className="term-list">
                    {results.topTerms.map((item) => (
                      <span className="term-chip" key={item.term}>
                        {item.term}
                        <strong>{item.count}</strong>
                      </span>
                    ))}
                  </div>
                </section>

                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>Lexicon sentiment</h2>
                      <p>
                        A rough keyword signal—not a substitute for
                        qualitative review.
                      </p>
                    </div>
                  </div>

                  <div className="sentiment-list">
                    {(
                      [
                        ['Positive', results.sentiment.positive],
                        ['Neutral', results.sentiment.neutral],
                        ['Negative', results.sentiment.negative],
                      ] as const
                    ).map(([label, value]) => (
                      <div className="sentiment-row" key={label}>
                        <div>
                          <span>{label}</span>
                          <strong>{value}</strong>
                        </div>
                        <div className="progress-track">
                          <div
                            className="progress-bar"
                            style={{
                              width: `${
                                sentimentTotal
                                  ? (value / sentimentTotal) * 100
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>Matching comments</h2>
                    <p>
                      Results are grouped under their source post and
                      retain direct Reddit links.
                    </p>
                  </div>
                </div>

                <div className="post-list">
                  {results.posts.map((post) => (
                    <details className="post-card" key={post.id} open>
                      <summary>
                        <div>
                          <h3>{post.title}</h3>
                          <p>
                            {post.comments.length} matching comments ·{' '}
                            {post.score} post points · u/{post.author}
                          </p>
                        </div>
                        <span>View</span>
                      </summary>

                      <div className="post-content">
                        <button
                          className="text-button"
                          onClick={() =>
                            navigateTo(
                              toRedditUrl(post.permalink)
                            )
                          }
                        >
                          Open original post
                        </button>

                        <div className="comment-list">
                          {post.comments.map((comment) => (
                            <article
                              className="comment-card"
                              key={comment.id}
                            >
                              <div className="comment-meta">
                                <span>u/{comment.author}</span>
                                <span>{comment.score} points</span>
                                <span>
                                  {formatDate(comment.createdAt)}
                                </span>
                              </div>
                              <p>
                                {highlightKeyword(
                                  comment.body,
                                  results.keyword
                                )}
                              </p>
                              <button
                                className="text-button"
                                onClick={() =>
                                  navigateTo(
                                    toRedditUrl(
                                      comment.permalink
                                    )
                                  )
                                }
                              >
                                Open comment
                              </button>
                            </article>
                          ))}
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
