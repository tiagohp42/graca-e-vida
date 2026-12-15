@echo off
rem Atalho para Windows: arraste nada, só dê dois cliques e cole o link.
cd /d "%~dp0"
set /p LINK=Cole o link do episodio do YouTube e aperte Enter: 
python cortes.py tudo "%LINK%" --qtd 6
pause
