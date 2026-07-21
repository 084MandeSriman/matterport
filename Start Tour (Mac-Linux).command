#!/usr/bin/env bash
# Double-click this file (or run it) to start the apartment tour.
cd "$(dirname "$0")"

echo "Starting the apartment tour..."
python3 -m http.server 8080 &
SERVER_PID=$!

sleep 1

if command -v open >/dev/null 2>&1; then
  open "http://localhost:8080"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "http://localhost:8080"
else
  echo "Open this in your browser: http://localhost:8080"
fi

echo ""
echo "The tour is running. Keep this window open while you use it."
echo "Press Ctrl+C here when you're done to stop the server."
wait $SERVER_PID
