@echo off
title NexusAgent Scheduler Daemon
cd /d C:\nexus-agent
npx tsx apps/cli/src/index.ts schedule daemon
pause
