# =============================================================================
# Deploy Frontend to Firebase Hosting
# Run this script from the project root: .\deploy-frontend.ps1
# =============================================================================

param(
    [Parameter(Mandatory=$true)]
    [string]$ProjectId,

    [Parameter(Mandatory=$true)]
    [string]$BackendUrl
)

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Deploying Frontend to Firebase Hosting" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Project     : $ProjectId"
Write-Host "Backend URL : $BackendUrl"
Write-Host ""

# Write the production .env
Write-Host "[1/5] Writing .env.production..." -ForegroundColor Yellow
$EnvContent = "VITE_BACKEND_URL=$BackendUrl"
Set-Content -Path ".\frontend\.env.production" -Value $EnvContent
Write-Host "      VITE_BACKEND_URL=$BackendUrl"

# Write .firebaserc
Write-Host "[2/5] Configuring Firebase project..." -ForegroundColor Yellow
$FirebaseRc = @"
{
  "projects": {
    "default": "$ProjectId"
  }
}
"@
Set-Content -Path ".\frontend\.firebaserc" -Value $FirebaseRc

# Install frontend dependencies if needed
Write-Host "[3/5] Installing frontend dependencies..." -ForegroundColor Yellow
Set-Location .\frontend
npm install

# Build the production bundle
Write-Host "[4/5] Building production bundle..." -ForegroundColor Yellow
npm run build

if ($LASTEXITCODE -ne 0) {
    Write-Host "Build failed! Fix errors above and re-run." -ForegroundColor Red
    Set-Location ..
    exit 1
}

# Deploy to Firebase Hosting using npx (no global install needed)
Write-Host "[5/5] Deploying to Firebase Hosting..." -ForegroundColor Yellow

# Check if already logged in; if not, open browser login
$loginCheck = npx firebase-tools@latest login:list 2>&1
if ($loginCheck -notmatch "@") {
    Write-Host "      Opening browser for Firebase login..." -ForegroundColor Gray
    npx firebase-tools@latest login
}

npx firebase-tools@latest use $ProjectId
npx firebase-tools@latest deploy --only hosting

Set-Location ..

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "  Frontend deployed successfully!" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
Write-Host ""
Write-Host "  Your app is live at:" -ForegroundColor Green
Write-Host "  https://$ProjectId.web.app" -ForegroundColor Cyan
Write-Host ""
Write-Host "FINAL STEP - Lock down CORS on the backend:" -ForegroundColor Yellow
$CorsCmd = "  gcloud run services update exam-backend --region asia-south1 --set-env-vars FRONTEND_URL=https://$ProjectId.web.app --project $ProjectId"
Write-Host $CorsCmd -ForegroundColor White
Write-Host ""
