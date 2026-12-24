#!/usr/bin/env bash
# Runs the instrumented tests on the device adb sees, with the libraries of one ABI, and prints the
# figures they measured. Gradle has built the two packages (assembleDebug assembleDebugAndroidTest).
#
#   android/instrumented-tests.sh <arm64-v8a|x86_64>
set -euo pipefail

cd "$(dirname "$0")/app/build/outputs/apk"
adb="$ANDROID_HOME/platform-tools/adb"

"$adb" install -r --abi "$1" debug/app-debug.apk
"$adb" install -r androidTest/debug/app-debug-androidTest.apk
"$adb" logcat -c
# `am` succeeds even when a test fails: what it says is the verdict.
said=$("$adb" shell am instrument -w melodie.trial.test/androidx.test.runner.AndroidJUnitRunner)
echo "$said"
"$adb" logcat -d -v raw -s melodie-trial:I
grep -q '^OK (' <<< "$said"
