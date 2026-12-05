# Paddock 0.6.0-preview.55

- Installed copies start on every PC. The screen-capture image library (sharp) was missing from the installer and stopped Paddock with "Cannot find module 'sharp'". It now ships with the app, and the packaged-app test checks for it.
- Paddock pauses its star and lighting animations while another window has focus, so a game keeps the GPU.
- Background usage checks run at lower priority, update the screen less often, and run every 10 minutes while Paddock is not focused. Focusing Paddock refreshes them at once.
- The log names a task that blocks the main thread for 150 ms or more (Responsiveness: task:Usage checks stalled ...).
- The optional Vim controls are removed.
