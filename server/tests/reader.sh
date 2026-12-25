#!/bin/sh
# The program that reads the tags and the sounds, for the tests of `scan.rs`, which put a link to it in a folder of their own.
# It is the real one, `$0.real`, but while one of these files is there. It is started without a PATH.
if [ -e "$0.killed" ]; then
  # As by the system, when the memory of the machine is missing.
  echo ready
  read -r _
  kill -KILL $$
elif [ -e "$0.slow" ]; then
  # Computes without end, with a small part of a processor, until its limit ends it.
  echo ready
  read -r _
  turn=0
  while [ $turn -lt 36 ]; do
    count=0
    while [ $count -lt 500000 ]; do count=$((count + 1)); done
    /bin/sleep 1
    turn=$((turn + 1))
  done
  kill -XCPU $$
elif [ -e "$0.broken" ] && [ "$1" = read-sound ]; then
  # As by an ffmpeg that lacks a library.
  exit 127
elif [ -e "$0.failing" ] && [ "$1" = read-sound ] && [ -n "$2" ]; then
  # The disk fails from the middle of the file on.
  FAIL_FROM=$(($(/usr/bin/stat -c %s "$2") / 2))
  export FAIL_FROM FAIL_FILE="$2" LD_PRELOAD="$0.failing.so"
  exec "$0.real" "$@"
else
  if [ -e "$0.refusing" ] && [ "$1" = read-sound ]; then
    # As by the system too, for the files whose path has this text.
    read -r refused < "$0.refusing"
    case "$2" in
    *"$refused"*)
      echo "$2" >> "$0.tried"
      kill -KILL $$
      ;;
    esac
  fi
  exec "$0.real" "$@"
fi
