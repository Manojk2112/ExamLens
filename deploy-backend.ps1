# =============================================================================
# Deploy Backend to Google Cloud Run
# Run this script from the project root: .\deploy-backend.ps1
# =============================================================================

param(
    [Parameter(Mandatory=$true)]
    [string]$ProjectId,

    [string]$Region = "asia-south1",
    [string]$ServiceName = "exam-backend"
)

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Deploying Backend to Google Cloud Run" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Project  : $ProjectId"
Write-Host "Region   : $Region"
Write-Host "Service  : $ServiceName"
Write-Host ""

# Set the active project and quota project
Write-Host "[1/6] Setting GCP project..." -ForegroundColor Yellow
gcloud config set project $ProjectId
gcloud auth application-default set-quota-project $ProjectId 2>$null

# Enable ALL required APIs
Write-Host "[2/6] Enabling required APIs..." -ForegroundColor Yellow
gcloud services enable `
    run.googleapis.com `
    cloudbuild.googleapis.com `
    artifactregistry.googleapis.com `
    storage.googleapis.com `
    iam.googleapis.com `
    --project=$ProjectId
if ($LASTEXITCODE -ne 0) { Write-Host "API enable failed" -ForegroundColor Red; exit 1 }

# Get project number and grant IAM to Cloud Build SA
Write-Host "[3/6] Configuring Cloud Build permissions..." -ForegroundColor Yellow
$ProjectNumber = (gcloud projects describe $ProjectId --format="value(projectNumber)")
Write-Host "      Project number: $ProjectNumber"

$CB_SA = "${ProjectNumber}@cloudbuild.gserviceaccount.com"
$CE_SA = "${ProjectNumber}-compute@developer.gserviceaccount.com"

gcloud projects add-iam-policy-binding $ProjectId --member="serviceAccount:$CB_SA" --role="roles/storage.admin" --quiet 2>$null
gcloud projects add-iam-policy-binding $ProjectId --member="serviceAccount:$CB_SA" --role="roles/run.admin" --quiet 2>$null
gcloud projects add-iam-policy-binding $ProjectId --member="serviceAccount:$CB_SA" --role="roles/iam.serviceAccountUser" --quiet 2>$null
gcloud projects add-iam-policy-binding $ProjectId --member="serviceAccount:$CE_SA" --role="roles/storage.admin" --quiet 2>$null
gcloud projects add-iam-policy-binding $ProjectId --member="serviceAccount:$CE_SA" --role="roles/artifactregistry.admin" --quiet 2>$null

Write-Host "      Permissions granted. Waiting 15s for IAM propagation..." -ForegroundColor Gray
Start-Sleep -Seconds 15

# Create Artifact Registry repository if it doesn't exist
Write-Host "[4/6] Ensuring Artifact Registry repository exists..." -ForegroundColor Yellow
gcloud artifacts repositories create cloud-run-source-deploy `
    --repository-format=docker `
    --location=$Region `
    --project=$ProjectId 2>$null
# (It's OK if this already exists — error is suppressed)

# Deploy using Cloud Build
Write-Host "[5/6] Building & deploying via Cloud Build..." -ForegroundColor Yellow
gcloud run deploy $ServiceName `
    --source ./backend `
    --region $Region `
    --platform managed `
    --allow-unauthenticated `
    --port 8080 `
    --memory 512Mi `
    --cpu 1 `
    --min-instances 0 `
    --max-instances 10 `
    --project $ProjectId

if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "==========================================" -ForegroundColor Red
    Write-Host "  DEPLOYMENT FAILED — see errors above" -ForegroundColor Red
    Write-Host "==========================================" -ForegroundColor Red
    exit 1
}

# Fetch the deployed service URL
Write-Host "[6/6] Fetching service URL..." -ForegroundColor Yellow
$ServiceUrl = gcloud run services describe $ServiceName `
    --region $Region `
    --project $ProjectId `
    --format "value(status.url)"

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "  Backend deployed successfully!" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
Write-Host ""
Write-Host "  Cloud Run URL: $ServiceUrl" -ForegroundColor Green
Write-Host ""
Write-Host "NEXT STEP — run this command:" -ForegroundColor Yellow
Write-Host "  .\deploy-frontend.ps1 -ProjectId $ProjectId -BackendUrl '$ServiceUrl'" -ForegroundColor Cyan
Write-Host ""
