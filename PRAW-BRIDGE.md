REDDIT PRAW + DEVVIT BRIDGE

This package contains:

cloudrun\
  FastAPI + PRAW service deployed to Google Cloud Run.

devvit-patch\
  Replacement shared types, server proxy, and React UI.

deploy_cloud_run.cmd
  Enables Google APIs, prompts securely for Reddit credentials, creates
  Secret Manager values, creates a dedicated service account, and deploys
  the Cloud Run service.

configure_devvit.py
  Copies the Devvit patch into the existing project and updates devvit.json
  with the Cloud Run domain and two global settings.

SECURITY

- Reddit credentials stay in Google Secret Manager.
- The Cloud Run API token is stored in Google Secret Manager and Devvit's
  encrypted global secret settings.
- The React frontend receives none of these credentials.
- Delete .devvit-api-token.txt after configuring Devvit.

LIMITATION

PRAW's subreddit comment listing searches the recent comment window exposed
by Reddit, normally up to about 1,000 comments. It is not a complete
historical comment archive.
