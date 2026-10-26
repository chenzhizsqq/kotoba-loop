#!/bin/bash
cd "$(dirname "$0")" || exit 1
bash scripts/dev.sh
result=$?
if [ "$result" -ne 0 ]; then
  echo '启动未完成，请查看上方提示。按回车关闭。'
  read -r
fi
exit "$result"
