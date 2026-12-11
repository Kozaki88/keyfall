# Keyfall

Falling-notes piano lessons from MIDI files, in the browser. In Practice mode it listens through the microphone and waits until you play the right notes; Watch mode plays the song for you. Works on phones and installs to the home screen.

- Open a sample or your own `.mid` file (file picker or drag and drop; your files stay on your device).
- Notes that start together form a step; a step with the same notes as the one before keeps its colour, otherwise the colour changes.
- The microphone needs HTTPS (or localhost).

Run locally: `python3 -m http.server 5178`, then open http://localhost:5178.
Detector tests: open the app on localhost and run `const h = await import('/tests/harness.js'); await h.runAll()` in the console.

Sample credits: see [songs/README.md](songs/README.md).
