@echo off
setlocal
chcp 65001 >nul
if "%~1"=="" (
  echo 用法：把要检查的文件或图片拖到本脚本上，或运行：
  echo   check-sensitive.cmd 文件路径 [更多文件...]
  pause
  exit /b 2
)
node "%~dp0tools\check-sensitive.mjs" %*
set "code=%ERRORLEVEL%"
if not "%code%"=="0" pause
exit /b %code%
