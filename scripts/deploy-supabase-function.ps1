param(
  [Alias('Function')]
  [string[]]$Functions,
  [switch]$All,
  [switch]$List,
  [switch]$SkipRestart,
  [string]$ConfigFile = '.env.deploy'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Write-Step {
  param([string]$Message)
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Load-EnvFile {
  param([string]$Path)

  if (-not (Test-Path -LiteralPath $Path)) {
    return
  }

  foreach ($rawLine in Get-Content -LiteralPath $Path) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith('#')) {
      continue
    }

    $separatorIndex = $line.IndexOf('=')
    if ($separatorIndex -lt 1) {
      continue
    }

    $name = $line.Substring(0, $separatorIndex).Trim()
    $value = $line.Substring($separatorIndex + 1)

    if (
      ($value.StartsWith('"') -and $value.EndsWith('"')) -or
      ($value.StartsWith("'") -and $value.EndsWith("'"))
    ) {
      $value = $value.Substring(1, $value.Length - 2)
    }

    [Environment]::SetEnvironmentVariable($name, $value, 'Process')
  }
}

function Get-RequiredEnv {
  param([string]$Name)

  $value = [Environment]::GetEnvironmentVariable($Name, 'Process')
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "Missing required setting: $Name"
  }

  return $value.Trim()
}

function Get-OptionalEnv {
  param(
    [string]$Name,
    [string]$DefaultValue = ''
  )

  $value = [Environment]::GetEnvironmentVariable($Name, 'Process')
  if ([string]::IsNullOrWhiteSpace($value)) {
    return $DefaultValue
  }

  return $value.Trim()
}

function Get-OptionalBoolEnv {
  param(
    [string]$Name,
    [bool]$DefaultValue = $false
  )

  $value = [Environment]::GetEnvironmentVariable($Name, 'Process')
  if ([string]::IsNullOrWhiteSpace($value)) {
    return $DefaultValue
  }

  switch ($value.Trim().ToLowerInvariant()) {
    '1' { return $true }
    'true' { return $true }
    'yes' { return $true }
    'y' { return $true }
    'on' { return $true }
    '0' { return $false }
    'false' { return $false }
    'no' { return $false }
    'n' { return $false }
    'off' { return $false }
    default { throw "Invalid boolean value for ${Name}: $value" }
  }
}

function Assert-Command {
  param([string]$Name)

  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Required command not found in PATH: $Name"
  }
}

function New-SshSessionOptions {
  param(
    [string]$DeployPort,
    [string]$DeployHost,
    [string]$RepoRoot,
    [string]$SshKeyPath = ''
  )

  $controlDir = Join-Path $RepoRoot '.ssh-control'
  New-Item -ItemType Directory -Path $controlDir -Force | Out-Null
  $controlPath = [System.IO.Path]::GetFullPath((Join-Path $controlDir ("kalamapp-ssh-{0}-{1}" -f $DeployHost, $DeployPort)))
  $identityArgs = @()
  if (-not [string]::IsNullOrWhiteSpace($SshKeyPath)) {
    $identityArgs = @('-i', $SshKeyPath)
  }
  return [pscustomobject]@{
    SshArgs = @(
      '-p', $DeployPort,
      '-o', 'ControlMaster=auto',
      '-o', 'ControlPersist=600',
      '-o', "ControlPath=$controlPath"
    ) + $identityArgs
    ScpArgs = @(
      '-P', $DeployPort,
      '-o', 'ControlMaster=auto',
      '-o', 'ControlPersist=600',
      '-o', "ControlPath=$controlPath"
    ) + $identityArgs
  }
}

function Resolve-SshKeyPath {
  param(
    [string]$ConfiguredPath,
    [string]$RepoRoot
  )

  if ([string]::IsNullOrWhiteSpace($ConfiguredPath)) {
    return ''
  }

  $candidate = $ConfiguredPath.Trim()
  if (-not [System.IO.Path]::IsPathRooted($candidate)) {
    $candidate = Join-Path $RepoRoot $candidate
  }

  $resolved = [System.IO.Path]::GetFullPath($candidate)
  if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
    throw "DEPLOY_SSH_KEY_PATH was not found: $resolved"
  }

  return $resolved
}

function Get-LocalFunctionNames {
  param([string]$FunctionsRoot)

  if (-not (Test-Path -LiteralPath $FunctionsRoot)) {
    throw "Local functions directory was not found: $FunctionsRoot"
  }

  return @(Get-ChildItem -LiteralPath $FunctionsRoot -Directory | Select-Object -ExpandProperty Name | Sort-Object)
}

function Normalize-RequestedFunctions {
  param(
    [string[]]$RequestedFunctions,
    [string[]]$AvailableFunctions,
    [switch]$DeployAll
  )

  if ($DeployAll) {
    return @($AvailableFunctions)
  }

  $normalized = @()
  foreach ($entry in ($RequestedFunctions | Where-Object { $_ -ne $null })) {
    foreach ($piece in ($entry -split ',')) {
      $name = $piece.Trim()
      if ($name) {
        $normalized += $name
      }
    }
  }

  $normalized = @($normalized | Select-Object -Unique)
  if (-not $normalized.Count) {
    throw 'No function names were provided. Use -Function taxpayer_system or -All.'
  }

  foreach ($name in $normalized) {
    if ($name -notmatch '^[A-Za-z0-9_-]+$') {
      throw "Invalid function name: $name"
    }
    if ($AvailableFunctions -notcontains $name) {
      throw "Function not found locally: $name"
    }
  }

  return $normalized
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$functionsRoot = Join-Path $repoRoot 'supabase/functions'
$localArchive = $null
$archiveStagingRoot = $null
$sshCommonArgs = $null
$target = $null
$sharedSessionOpened = $false

Push-Location $repoRoot
try {
  $availableFunctions = Get-LocalFunctionNames -FunctionsRoot $functionsRoot

  if ($List) {
    if (-not $availableFunctions.Count) {
      Write-Host 'No local Supabase functions were found.'
      exit 0
    }

    Write-Host 'Local Supabase functions:' -ForegroundColor Yellow
    $availableFunctions | ForEach-Object { Write-Host "- $_" }
    exit 0
  }

  $selectedFunctions = @(Normalize-RequestedFunctions -RequestedFunctions $Functions -AvailableFunctions $availableFunctions -DeployAll:$All)

  Load-EnvFile -Path (Join-Path $repoRoot $ConfigFile)

  Assert-Command -Name 'ssh'
  Assert-Command -Name 'scp'
  Assert-Command -Name 'tar'

  $deployHost = Get-RequiredEnv -Name 'DEPLOY_HOST'
  $deployPort = Get-OptionalEnv -Name 'DEPLOY_PORT' -DefaultValue '22'
  $deployUser = Get-RequiredEnv -Name 'DEPLOY_USER'
  $sshKeyPath = Resolve-SshKeyPath -ConfiguredPath (Get-OptionalEnv -Name 'DEPLOY_SSH_KEY_PATH') -RepoRoot $repoRoot
  $functionsPath = Get-RequiredEnv -Name 'DEPLOY_FUNCTIONS_PATH'
  $composeDir = Get-OptionalEnv -Name 'DEPLOY_FUNCTIONS_COMPOSE_DIR'
  $composeFile = Get-OptionalEnv -Name 'DEPLOY_FUNCTIONS_COMPOSE_FILE' -DefaultValue 'docker-compose.yml'
  $functionsService = Get-OptionalEnv -Name 'DEPLOY_FUNCTIONS_SERVICE' -DefaultValue 'functions'
  $archiveName = Get-OptionalEnv -Name 'DEPLOY_FUNCTIONS_ARCHIVE_NAME' -DefaultValue 'kalamapp-supabase-functions.tar.gz'
  $filesWithSudo = Get-OptionalBoolEnv -Name 'DEPLOY_FUNCTIONS_FILES_WITH_SUDO' -DefaultValue $false
  $restartWithSudo = Get-OptionalBoolEnv -Name 'DEPLOY_FUNCTIONS_RESTART_WITH_SUDO' -DefaultValue $false
  $restartExisting = Get-OptionalBoolEnv -Name 'DEPLOY_FUNCTIONS_RESTART_EXISTING' -DefaultValue $false
  $shouldRestart = -not $SkipRestart
  $needsTty = $filesWithSudo -or $restartWithSudo
  $useSharedSsh = Get-OptionalBoolEnv -Name 'DEPLOY_USE_SHARED_SSH' -DefaultValue $false

  $localArchive = Join-Path ([System.IO.Path]::GetTempPath()) $archiveName
  if (Test-Path -LiteralPath $localArchive) {
    Remove-Item -LiteralPath $localArchive -Force
  }

  # Edge Functions are deployed as isolated folders. The workflow runner uses
  # a few pure runtime modules that intentionally live outside supabase/functions
  # for frontend reuse, so materialize deploy-local copies before creating its
  # archive. This avoids unresolved /home/shared and /home/utils imports in Deno.
  $archiveSourceRoot = $functionsRoot
  $archiveEntries = @($selectedFunctions)
  if ($selectedFunctions -contains 'mcp-server' -or $selectedFunctions -contains 'workflow-interval-runner' -or $selectedFunctions -contains 'goal-progress' -or $selectedFunctions -contains 'activity-performance') {
    $archiveStagingRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("kalamapp-functions-{0}" -f [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $archiveStagingRoot -Force | Out-Null

    foreach ($functionName in $selectedFunctions) {
      Copy-Item -LiteralPath (Join-Path $functionsRoot $functionName) -Destination (Join-Path $archiveStagingRoot $functionName) -Recurse -Force
    }

    foreach ($functionName in @('mcp-server', 'workflow-interval-runner', 'goal-progress', 'activity-performance')) {
      if (-not ($selectedFunctions -contains $functionName)) { continue }
      $runtimeDepsRoot = Join-Path $archiveStagingRoot "$functionName/_runtime-deps"
      New-Item -ItemType Directory -Path $runtimeDepsRoot -Force | Out-Null
      Copy-Item -LiteralPath (Join-Path $repoRoot 'shared/recordRuntime.ts') -Destination (Join-Path $runtimeDepsRoot 'recordRuntime.ts') -Force
      Copy-Item -LiteralPath (Join-Path $repoRoot 'shared/taskRuntimeCatalog.ts') -Destination (Join-Path $runtimeDepsRoot 'taskRuntimeCatalog.ts') -Force
      if ($functionName -ne 'activity-performance') {
        Copy-Item -LiteralPath (Join-Path $repoRoot 'shared/workflowConditionRuntime.ts') -Destination (Join-Path $runtimeDepsRoot 'workflowConditionRuntime.ts') -Force
      }
      if ($functionName -eq 'mcp-server') {
        Copy-Item -LiteralPath (Join-Path $repoRoot 'utils/processGraph.ts') -Destination (Join-Path $runtimeDepsRoot 'processGraph.ts') -Force
      }
      if ($functionName -eq 'activity-performance') {
        Copy-Item -LiteralPath (Join-Path $repoRoot 'utils/formulaRuntime.ts') -Destination (Join-Path $runtimeDepsRoot 'formulaRuntime.ts') -Force
      }
      if ($functionName -eq 'workflow-interval-runner') {
        Copy-Item -LiteralPath (Join-Path $repoRoot 'shared/processTemplateSystemVariables.ts') -Destination (Join-Path $runtimeDepsRoot 'processTemplateSystemVariables.ts') -Force
        Copy-Item -LiteralPath (Join-Path $repoRoot 'shared/workflowMutationContract.ts') -Destination (Join-Path $runtimeDepsRoot 'workflowMutationContract.ts') -Force
        Copy-Item -LiteralPath (Join-Path $repoRoot 'shared/workflowMessagingContract.ts') -Destination (Join-Path $runtimeDepsRoot 'workflowMessagingContract.ts') -Force
        Copy-Item -LiteralPath (Join-Path $repoRoot 'utils/formulaRuntime.ts') -Destination (Join-Path $runtimeDepsRoot 'formulaRuntime.ts') -Force
      }
    }
    # این توابع از ماژول‌های مشترک بیرون از پوشهٔ خودشان import می‌کنند. بدون
    # بسته‌بندی _shared، نسخهٔ قدیمی سرور کنار نسخهٔ جدید function می‌ماند و Deno
    # هنگام بوت ممکن است export موردنیاز را پیدا نکند.
    Copy-Item -LiteralPath (Join-Path $functionsRoot '_shared') -Destination (Join-Path $archiveStagingRoot '_shared') -Recurse -Force
    $archiveEntries += '_shared'
    $archiveSourceRoot = $archiveStagingRoot
  }

  # Every function may import ../_shared, including email and user management.
  # Include shared dependencies for ordinary deployments as well as workflow bundles.
  # external-connectors is verified as a self-contained folder in CI.
  $connectorOnly = $selectedFunctions.Count -eq 1 -and $selectedFunctions[0] -eq 'external-connectors'
  if (-not $connectorOnly -and (Test-Path -LiteralPath (Join-Path $archiveSourceRoot '_shared')) -and -not ($archiveEntries -contains '_shared')) {
    $archiveEntries += '_shared'
  }

  Write-Step "Packing functions: $($selectedFunctions -join ', ')"
  $tarArgs = @('-czf', $localArchive, '-C', $archiveSourceRoot, '--') + $archiveEntries
  & tar @tarArgs
  if ($LASTEXITCODE -ne 0) {
    throw 'Could not create function deploy archive.'
  }

  $target = '{0}@{1}' -f $deployUser, $deployHost
  $remoteArchive = "/tmp/$archiveName"
  $identityArgs = @()
  if (-not [string]::IsNullOrWhiteSpace($sshKeyPath)) {
    $identityArgs = @('-i', $sshKeyPath)
  }
  $sshCommonArgs = @('-p', $deployPort) + $identityArgs
  $scpCommonArgs = @('-P', $deployPort) + $identityArgs
  if ($useSharedSsh) {
    $sessionOptions = New-SshSessionOptions -DeployPort $deployPort -DeployHost $deployHost -RepoRoot $repoRoot -SshKeyPath $sshKeyPath
    $sshCommonArgs = $sessionOptions.SshArgs
    $scpCommonArgs = $sessionOptions.ScpArgs
  }

  if ($useSharedSsh) {
    Write-Step "Opening shared SSH session to $target"
    & ssh @sshCommonArgs -Nf $target
    if ($LASTEXITCODE -eq 0) {
      $sharedSessionOpened = $true
    } else {
      Write-Warning 'Shared SSH session is not available on this client. Falling back to direct ssh/scp calls.'
      $sshCommonArgs = @('-p', $deployPort) + $identityArgs
      $scpCommonArgs = @('-P', $deployPort) + $identityArgs
    }
  }

  Write-Step "Uploading archive to $target"
  & scp @scpCommonArgs $localArchive "$target`:$remoteArchive"
  if ($LASTEXITCODE -ne 0) {
    throw 'Upload failed.'
  }

  $remoteScript = @'
set -euo pipefail

FUNCTIONS_PATH="$1"
ARCHIVE="$2"
COMPOSE_DIR="$3"
COMPOSE_FILE="$4"
FUNCTIONS_SERVICE="$5"
FILES_WITH_SUDO="$6"
SHOULD_RESTART="$7"
RESTART_WITH_SUDO="$8"
RESTART_EXISTING="$9"
shift 9
FUNCTION_NAMES=("$@")

if [ "${#FUNCTION_NAMES[@]}" -eq 0 ]; then
  echo "No function names were provided." >&2
  exit 1
fi

STAGING_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$STAGING_DIR" "$ARCHIVE"
}
trap cleanup EXIT

run_files_cmd() {
  if [ "$FILES_WITH_SUDO" = "1" ]; then
    sudo "$@"
  else
    "$@"
  fi
}

run_docker_cmd() {
  if [ "$RESTART_WITH_SUDO" = "1" ]; then
    sudo docker "$@"
  else
    docker "$@"
  fi
}

replace_dir() {
  local src="$1"
  local dst="$2"
  if [ -z "$FUNCTIONS_PATH" ] || [ "$FUNCTIONS_PATH" = "/" ] || [ -z "$dst" ] || [ "$dst" = "/" ] || [ "$dst" = "$FUNCTIONS_PATH" ]; then
    echo "Refusing to replace unsafe path: $dst" >&2
    exit 1
  fi

  if [ "$FILES_WITH_SUDO" = "1" ]; then
    run_files_cmd rm -rf "$dst"
    run_files_cmd mkdir -p "$dst"
    run_files_cmd cp -a "$src/." "$dst/"
    return
  fi

  if [ -e "$dst" ]; then
    if ! rm -rf "$dst" 2>/dev/null; then
      if command -v sudo >/dev/null 2>&1; then
        sudo -n rm -rf "$dst"
      else
        rm -rf "$dst"
      fi
    fi
  fi

  if ! (mkdir -p "$dst" && cp -a "$src/." "$dst/") 2>/dev/null; then
    if command -v sudo >/dev/null 2>&1; then
      sudo -n mkdir -p "$dst"
      sudo -n cp -a "$src/." "$dst/"
      sudo -n chown -R "$(id -un):$(id -gn)" "$dst" || true
    else
      mkdir -p "$dst"
      cp -a "$src/." "$dst/"
    fi
  fi
}

RUNNING_SERVICE_ID=""
if [ "$SHOULD_RESTART" = "1" ] && [ "$RESTART_EXISTING" = "1" ]; then
  if [ -z "$COMPOSE_DIR" ] || [ ! -d "$COMPOSE_DIR" ]; then
    echo 'The Compose directory is required to identify the existing Functions container.' >&2
    exit 1
  fi
  # Keep the running service configuration for code-only deployments. Compose
  # up reads environment files owned by the operator even when no settings changed.
  RUNNING_SERVICE_ID="$(run_docker_cmd ps -aq \
    --filter "label=com.docker.compose.project.working_dir=$COMPOSE_DIR" \
    --filter "label=com.docker.compose.service=$FUNCTIONS_SERVICE")"
  if [[ ! "$RUNNING_SERVICE_ID" =~ ^[a-f0-9]{12,64}$ ]]; then
    echo 'Expected exactly one existing Functions container for this Compose directory.' >&2
    exit 1
  fi
fi

run_files_cmd mkdir -p "$FUNCTIONS_PATH"
tar -xzf "$ARCHIVE" -C "$STAGING_DIR"

if [ -d "$STAGING_DIR/_shared" ]; then
  replace_dir "$STAGING_DIR/_shared" "$FUNCTIONS_PATH/_shared"
fi

for function_name in "${FUNCTION_NAMES[@]}"; do
  if [ ! -d "$STAGING_DIR/$function_name" ]; then
    echo "Function folder is missing in archive: $function_name" >&2
    exit 1
  fi

  replace_dir "$STAGING_DIR/$function_name" "$FUNCTIONS_PATH/$function_name"
done

if [ "$SHOULD_RESTART" = "1" ]; then
  if [ "$RESTART_EXISTING" = "1" ]; then
    run_docker_cmd restart "$RUNNING_SERVICE_ID" >/dev/null
    if [ "$(run_docker_cmd inspect -f '{{.State.Running}}' "$RUNNING_SERVICE_ID")" != "true" ]; then
      echo 'The Functions container did not resume after restart.' >&2
      exit 1
    fi
  elif [ -z "$COMPOSE_DIR" ]; then
    echo "Functions copied. Restart skipped because DEPLOY_FUNCTIONS_COMPOSE_DIR is empty."
  else
    if [ ! -d "$COMPOSE_DIR" ]; then
      echo "Compose directory was not found: $COMPOSE_DIR" >&2
      exit 1
    fi

    cd "$COMPOSE_DIR"

    run_docker_cmd compose -f "$COMPOSE_FILE" up -d --force-recreate "$FUNCTIONS_SERVICE"
  fi
fi

echo "Deployed functions: ${FUNCTION_NAMES[*]}"
'@

  $sshArgs = @()
  if ($needsTty) {
    $sshArgs += '-tt'
  }
  $sshArgs += @(
    $target,
    'bash',
    '-s',
    '--',
    $functionsPath,
    $remoteArchive,
    $composeDir,
    $composeFile,
    $functionsService,
    $(if ($filesWithSudo) { '1' } else { '0' }),
    $(if ($shouldRestart) { '1' } else { '0' }),
    $(if ($restartWithSudo) { '1' } else { '0' }),
    $(if ($restartExisting) { '1' } else { '0' })
  ) + $selectedFunctions

  Write-Step 'Copying functions on server'
  $remoteScriptLf = $remoteScript -replace "`r", ''
  # Docker Compose writes non-fatal warnings (such as an existing orphan
  # container) to stderr.  Keep those visible, but use ssh's exit code as the
  # deploy result so PowerShell does not stop before the check below.
  $previousErrorAction = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $remoteScriptLf | & ssh @sshCommonArgs @sshArgs
    $remoteExitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorAction
  }
  if ($remoteExitCode -ne 0) {
    throw 'Remote function deploy failed.'
  }

  Write-Step 'Supabase function deploy completed successfully'
}
finally {
  if ($sharedSessionOpened -and $sshCommonArgs -and $target) {
    & ssh @sshCommonArgs -O exit $target 2>$null | Out-Null
  }

  Pop-Location

  if ($localArchive -and (Test-Path -LiteralPath $localArchive)) {
    Remove-Item -LiteralPath $localArchive -Force -ErrorAction SilentlyContinue
  }

  if ($archiveStagingRoot -and (Test-Path -LiteralPath $archiveStagingRoot)) {
    Remove-Item -LiteralPath $archiveStagingRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
