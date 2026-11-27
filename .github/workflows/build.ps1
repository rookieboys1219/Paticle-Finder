# Paticle Finder 설치 파일 만들기
# 백신(Windows 보안 · Norton 등)이 임시 파일을 잠깐 붙잡아 "spawn UNKNOWN" 으로 실패하면 자동으로 다시 시도해요.
# 임시 폴더를 이 프로젝트 안(.tmp)으로 바꿔서, 백신 예외는 이 폴더 하나만 걸면 돼요.
Set-Location $PSScriptRoot
$tmp = Join-Path $PSScriptRoot '.tmp'
New-Item -ItemType Directory -Force $tmp | Out-Null
$env:TEMP = $tmp
$env:TMP = $tmp
$ver = (Get-Content package.json -Raw | ConvertFrom-Json).version
for ($i = 1; $i -le 3; $i++) {
  if (Test-Path dist) { Remove-Item -Recurse -Force dist }
  Write-Host ""
  Write-Host "=== Paticle Finder $ver 설치 파일 만들기 ($i / 3) ===" -ForegroundColor Cyan
  npm run dist
  if ($LASTEXITCODE -eq 0 -and (Test-Path 'dist\latest.yml')) {
    Write-Host ""
    Write-Host "완료! dist 폴더의 3개 파일을 GitHub Release (Tag v$ver) 에 올리면 돼요:" -ForegroundColor Green
    Write-Host "  PaticleFinder-Setup.exe"
    Write-Host "  PaticleFinder-Setup.exe.blockmap"
    Write-Host "  latest.yml"
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
    exit 0
  }
  Write-Host "실패했어요. 5초 뒤 다시 시도해요..." -ForegroundColor Yellow
  Start-Sleep -Seconds 5
}
Write-Host ""
Write-Host "3번 모두 실패했어요. Windows 보안에서 이 폴더를 검사 예외로 추가한 뒤 다시 실행해 주세요:" -ForegroundColor Red
Write-Host "  $PSScriptRoot"
exit 1
