# Prototype runner. Redeploys the stack when asked, signs the test user in, and runs probe.mjs.
# Tokens and the password stay in variables and are never written to output.
param([switch]$Deploy)

$env:PYTHONUTF8 = '1'; $env:PYTHONIOENCODING = 'utf-8'; $env:SAM_CLI_TELEMETRY = '0'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$p = $PSScriptRoot
$sam = 'C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd'
$common = @('--profile', 'winterhacks', '--region', 'ap-southeast-2')
$stack = 'oddjobs-proto'
Write-Output "start $(Get-Date -Format 'HH:mm:ss')"

if ($Deploy) {
    & $sam validate --lint --template-file "$p\template.yaml" @common 2>&1 | Out-Null
    Write-Output "validate exit=$LASTEXITCODE"
    $t0 = Get-Date
    & $sam deploy --template-file "$p\template.yaml" --stack-name $stack @common --resolve-s3 --capabilities CAPABILITY_IAM `
        --no-confirm-changeset --no-fail-on-empty-changeset --parameter-overrides 'Stage=proto' 'AllowedEmailDomains=example.edu' `
        --tags 'project=oddjobs' 'stage=proto' 2>&1 | Out-String -Width 220 | ForEach-Object { $_ -replace '\d{12}', '<acct>' } |
        Set-Content -Encoding utf8 "$p\deploy.log"
    Write-Output "deploy exit=$LASTEXITCODE after $([int]((Get-Date) - $t0).TotalSeconds) s"
    Get-Content "$p\deploy.log" | Where-Object { $_ -match 'FAILED|ROLLBACK|Error|Successfully created/updated|No changes' } | Select-Object -First 20
}

$out = @{}
(aws cloudformation describe-stacks --stack-name $stack --query 'Stacks[0].Outputs' --output json @common | ConvertFrom-Json) |
    ForEach-Object { $out[$_.OutputKey] = $_.OutputValue }

$user = 'proto-poster@example.edu'
$pw = 'pw' + [guid]::NewGuid().ToString('N')
aws cognito-idp admin-set-user-password --user-pool-id $out.UserPoolId --username $user --password $pw --permanent @common | Out-Null
$auth = aws cognito-idp admin-initiate-auth --user-pool-id $out.UserPoolId --client-id $out.UserPoolClientId `
    --auth-flow ADMIN_USER_PASSWORD_AUTH --auth-parameters "USERNAME=$user,PASSWORD=$pw" --output json @common | ConvertFrom-Json
Write-Output "sign-in exit=$LASTEXITCODE gotIdToken=$([bool]$auth.AuthenticationResult.IdToken)"

$env:API_URL = $out.ApiUrl; $env:WEB_URL = $out.WebUrl
$env:ID_TOKEN = $auth.AuthenticationResult.IdToken; $env:ACCESS_TOKEN = $auth.AuthenticationResult.AccessToken
node "$p\probe.mjs" 2>&1 | Tee-Object -FilePath "$p\probe.log"
Write-Output "probe exit=$LASTEXITCODE"
$env:ID_TOKEN = $null; $env:ACCESS_TOKEN = $null
Write-Output "end $(Get-Date -Format 'HH:mm:ss')"
