<#
.SYNOPSIS
    开发日志辅助脚本
.DESCRIPTION
    用于创建每日开发日志或追加记录条目
.PARAMETER Action
    init  - 创建今天的日志文件（基于模板）
    log   - 追加一条记录到今天的日志
.PARAMETER Message
    要记录的消息内容
.PARAMETER Type
    日志类型：done（完成）、todo（待办）、issue（问题）、note（备注）
.EXAMPLE
    .\dev-log.ps1 init
    .\dev-log.ps1 log -Type done -Message "完成 Electron 框架搭建"
    .\dev-log.ps1 log -Type issue -Message "sharp 库在 Windows 上编译失败"
#>

param(
    [Parameter(Position=0)]
    [ValidateSet("init", "log")]
    [string]$Action = "log",

    [Parameter()]
    [ValidateSet("done", "todo", "issue", "note")]
    [string]$Type = "done",

    [Parameter()]
    [string]$Message = ""
)

$logDir = Join-Path $PSScriptRoot "dev-logs"
$today = Get-Date -Format "yyyy-MM-dd"
$logFile = Join-Path $logDir "$today.md"
$template = Join-Path $logDir "_template.md"
$now = Get-Date -Format "HH:mm"

switch ($Action) {
    "init" {
        if (Test-Path $logFile) {
            Write-Host "[跳过] 今天的日志文件已存在: $logFile" -ForegroundColor Yellow
        } else {
            (Get-Content $template) -replace '\{日期\}', $today | Set-Content $logFile -Encoding utf8
            Write-Host "[创建] 日志文件: $logFile" -ForegroundColor Green
        }
    }
    "log" {
        if (-not (Test-Path $logFile)) {
            (Get-Content $template) -replace '\{日期\}', $today | Set-Content $logFile -Encoding utf8
            Write-Host "[创建] 自动创建日志文件: $logFile" -ForegroundColor Green
        }
        
        $sectionMap = @{
            done  = "完成事项"
            todo  = "待办事项"
            issue = "遇到的问题"
            note  = "备注"
        }
        $section = $sectionMap[$Type]
        $entry = "- [$now] $Message"
        
        $content = Get-Content $logFile -Encoding utf8 -Raw
        $pattern = "## $section`r?`n"
        $replacement = "## $section`r`n$entry`r`n"
        $content = $content -replace $pattern, $replacement
        Set-Content $logFile -Value $content -Encoding utf8
        
        Write-Host "[记录] [$Type] $Message" -ForegroundColor Green
    }
}
