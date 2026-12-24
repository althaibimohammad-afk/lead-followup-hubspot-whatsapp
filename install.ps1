# Installs the project next to an n8n that already runs in Docker (container name: n8n).
# It does not restart n8n or change its settings. Safe to run again: your keys in n8n are kept.
Set-Location $PSScriptRoot
function Stop-Here($text) { Write-Host "`nSTOPPED: $text" -ForegroundColor Red; exit 1 }
docker inspect n8n --format "{{.State.Running}}" | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Here "The n8n container was not found. Start Docker Desktop and n8n, then run this again." }

if (-not (Test-Path .env)) { Copy-Item .env.example .env }
$text = [IO.File]::ReadAllText("$PSScriptRoot\.env")
if ($text -match 'YOUR_WHATSAPP_NUMBER') {
  do { $phone = (Read-Host "Your WhatsApp number, for the team alerts (example 0791234567)") -replace '[\s\-]', '' } until ($phone -match '^(07[789]\d{7}|\+?[1-9]\d{9,14})$')
  [IO.File]::WriteAllText("$PSScriptRoot\.env", $text.Replace('YOUR_WHATSAPP_NUMBER', $phone))
}

Write-Host "`n1 of 3  Database and pages" -ForegroundColor Cyan
docker compose up -d
if ($LASTEXITCODE -ne 0) { Stop-Here "Docker could not start the database or the pages." }
$ready = $false
foreach ($i in 1..60) {
  $n = docker compose exec -T postgres psql -h 127.0.0.1 -U leads -d leads -tAc "select count(*) from settings where key = 'sales_whatsapp'" 2>$null
  if ("$n".Trim() -eq '1') { $ready = $true; break }
  Start-Sleep 2
}
if (-not $ready) { Stop-Here "The database did not get ready. Run: docker compose logs postgres" }

Write-Host "`n2 of 3  Workflows" -ForegroundColor Cyan
$before = (docker exec n8n n8n list:workflow) -join "`n"
docker exec -u root n8n rm -rf /tmp/leads-workflows /tmp/leads-credentials.json
docker cp workflows n8n:/tmp/leads-workflows
if ($before -notmatch 'leadsWf02Process') {
  docker cp credentials.template.json n8n:/tmp/leads-credentials.json
  docker exec n8n n8n import:credentials --input=/tmp/leads-credentials.json
  if ($LASTEXITCODE -ne 0) { Stop-Here "n8n did not accept the credentials file." }
}
docker exec n8n n8n import:workflow --separate --input=/tmp/leads-workflows
if ($LASTEXITCODE -ne 0) { Stop-Here "n8n did not accept the workflows." }

Write-Host "`n3 of 3  Check" -ForegroundColor Cyan
docker exec n8n n8n list:workflow | Select-String 'Leads '
Write-Host "`nDONE. Next: put the keys in n8n and publish the five workflows." -ForegroundColor Green
