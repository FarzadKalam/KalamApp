# Sign a staged release after acceptance. Provisioning the stage is a separate step.
$packager = Join-Path (Split-Path -Parent $PSScriptRoot) 'installer/local/package_release.py'
& python $packager @args
exit $LASTEXITCODE
