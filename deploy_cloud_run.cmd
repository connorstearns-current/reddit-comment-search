@echo off
setlocal EnableExtensions EnableDelayedExpansion

set REGION=us-west1
set SERVICE=reddit-comment-search
set SERVICE_ACCOUNT_NAME=reddit-comment-search

for /f "delims=" %%i in ('gcloud config get-value project 2^>nul') do set PROJECT_ID=%%i

if "%PROJECT_ID%"=="" (
  echo No active Google Cloud project was found.
  echo Run: gcloud config set project YOUR_PROJECT_ID
  exit /b 1
)

if "%PROJECT_ID%"=="(unset)" (
  echo No active Google Cloud project was found.
  echo Run: gcloud config set project YOUR_PROJECT_ID
  exit /b 1
)

set SERVICE_ACCOUNT=%SERVICE_ACCOUNT_NAME%@%PROJECT_ID%.iam.gserviceaccount.com
set TOKEN_FILE=%~dp0.devvit-api-token.txt

echo.
echo Project: %PROJECT_ID%
echo Region:  %REGION%
echo Service: %SERVICE%
echo.

gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com --project "%PROJECT_ID%"
if errorlevel 1 exit /b 1

gcloud iam service-accounts describe "%SERVICE_ACCOUNT%" --project "%PROJECT_ID%" >nul 2>&1
if errorlevel 1 (
  gcloud iam service-accounts create "%SERVICE_ACCOUNT_NAME%" --project "%PROJECT_ID%" --display-name "Reddit Comment Search"
  if errorlevel 1 exit /b 1
)

python "%~dp0setup_gcp_secrets.py" --project "%PROJECT_ID%" --output-token-file "%TOKEN_FILE%"
if errorlevel 1 exit /b 1

for %%S in (reddit-client-id reddit-client-secret reddit-user-agent reddit-search-api-token) do (
  gcloud secrets add-iam-policy-binding "%%S" --project "%PROJECT_ID%" --member "serviceAccount:%SERVICE_ACCOUNT%" --role "roles/secretmanager.secretAccessor" >nul
  if errorlevel 1 exit /b 1
)

pushd "%~dp0cloudrun"

gcloud run deploy "%SERVICE%" ^
  --project "%PROJECT_ID%" ^
  --region "%REGION%" ^
  --source . ^
  --service-account "%SERVICE_ACCOUNT%" ^
  --allow-unauthenticated ^
  --cpu 1 ^
  --memory 512Mi ^
  --concurrency 4 ^
  --timeout 60 ^
  --min 0 ^
  --max 2 ^
  --cpu-throttling ^
  --set-secrets "REDDIT_CLIENT_ID=reddit-client-id:latest,REDDIT_CLIENT_SECRET=reddit-client-secret:latest,REDDIT_USER_AGENT=reddit-user-agent:latest,SEARCH_API_TOKEN=reddit-search-api-token:latest"

if errorlevel 1 (
  popd
  exit /b 1
)

popd

for /f "delims=" %%i in ('gcloud run services describe "%SERVICE%" --project "%PROJECT_ID%" --region "%REGION%" --format^="value(status.url)"') do set SERVICE_URL=%%i

if "%SERVICE_URL%"=="" (
  echo Deployment completed, but the service URL could not be read.
  exit /b 1
)

> "%~dp0cloud-run-url.txt" echo %SERVICE_URL%

echo.
echo Cloud Run deployment is ready:
echo %SERVICE_URL%
echo.
echo URL saved to:
echo %~dp0cloud-run-url.txt
echo.
echo Temporary Devvit API token saved to:
echo %TOKEN_FILE%
echo.

endlocal
