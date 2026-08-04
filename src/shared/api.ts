export type PostSort =
  | 'hot'
  | 'new'
  | 'top'
  | 'rising'
  | 'controversial';

export type Timeframe =
  | 'hour'
  | 'day'
  | 'week'
  | 'month'
  | 'year'
  | 'all';

export type CommentSort =
  | 'confidence'
  | 'top'
  | 'new'
  | 'controversial'
  | 'old'
  | 'random'
  | 'qa'
  | 'live';

export type MatchMode = 'phrase' | 'any' | 'all';

export type InitResponse = {
  type: 'init';
  subreddit: string;
  username: string;
};

export type ResearchRequest = {
  subreddit: string;
  keyword: string;
  matchMode: MatchMode;
  sort: PostSort;
  timeframe: Timeframe;
  commentSort: CommentSort;
  postLimit: number;
  commentsPerPost: number;
  minimumCommentScore: number;
  includeReplies: boolean;
};

export type ResearchComment = {
  id: string;
  parentId: string;
  body: string;
  author: string;
  score: number;
  createdAt: string;
  permalink: string;
};

export type ResearchPost = {
  id: string;
  title: string;
  body: string;
  author: string;
  score: number;
  commentCount: number;
  createdAt: string;
  permalink: string;
  comments: ResearchComment[];
};

export type TermCount = {
  term: string;
  count: number;
};

export type SentimentSummary = {
  positive: number;
  neutral: number;
  negative: number;
};

export type ResearchResponse = {
  type: 'research';
  subreddit: string;
  keyword: string;
  matchMode: MatchMode;
  generatedAt: string;
  scannedPostCount: number;
  scannedCommentCount: number;
  matchingPostCount: number;
  matchingCommentCount: number;
  posts: ResearchPost[];
  topTerms: TermCount[];
  sentiment: SentimentSummary;
};

export type ErrorResponse = {
  status: 'error';
  message: string;
};
