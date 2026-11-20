# Tạo .venv và cài thư viện cho từng service Python, tạo .env từ .env.example nếu chưa có.
# Chạy từ thư mục gốc repo:  .\scripts\setup-venvs.ps1
# Chỉ một service:           .\scripts\setup-venvs.ps1 -Service user-service

param([string]$Service = "")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$dirs = Get-ChildItem -Directory (Join-Path $root "services") |
    Where-Object { $Service -eq "" -or $_.Name -eq $Service }

foreach ($dir in $dirs) {
    Write-Host "==> $($dir.Name)" -ForegroundColor Cyan
    Push-Location $dir.FullName
    try {
        if (-not (Test-Path ".venv")) {
            python -m venv .venv
            if ($LASTEXITCODE -ne 0) { throw "Không tạo được venv cho $($dir.Name)" }
        }
        & .\.venv\Scripts\python.exe -m pip install --disable-pip-version-check -q --upgrade pip
        & .\.venv\Scripts\python.exe -m pip install --disable-pip-version-check -q -r requirements-dev.txt
        if ($LASTEXITCODE -ne 0) { throw "Cài thư viện thất bại cho $($dir.Name)" }
        if ((Test-Path ".env.example") -and -not (Test-Path ".env")) {
            Copy-Item ".env.example" ".env"
            Write-Host "    đã tạo .env từ .env.example"
        }
    }
    finally {
        Pop-Location
    }
}

$frontend = Join-Path $root "frontend"
if ((Test-Path "$frontend\.env.example") -and -not (Test-Path "$frontend\.env")) {
    Copy-Item "$frontend\.env.example" "$frontend\.env"
    Write-Host "==> frontend: đã tạo .env từ .env.example"
}

Write-Host "Xong. Kích hoạt venv: cd services\<service>; .\.venv\Scripts\Activate.ps1" -ForegroundColor Green
