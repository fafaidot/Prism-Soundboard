---
name: distribute
description: >-
  Complete end-to-end distribution pipeline for PRISM (Prism Soundboard).
  Bumps version, updates app version strings, builds installer executables, commits and pushes to GitHub, drafts patch notes, and publishes a new GitHub Release.
  Triggered when the user invokes /distribute or asks for a full release distribution.
---

# Distribute Skill (Full Pipeline)

This skill executes the entire release process in a single automated pipeline:
1. Version bump and in-app synchronization
2. Production build and NSIS installer packaging
3. Git commit & push to GitHub `main`
4. Patch notes generation & GitHub Release publishing with binary assets

## Complete Execution Sequence

Execute the four stages in order:

### Stage 1: Bump Version & Sync
```powershell
node scripts/bump-version.js
```
*(Optionally specify a target version: `node scripts/bump-version.js <version>`)*

### Stage 2: Build & Package
```powershell
npm run dist
```
Verify that `dist-release/Prism Soundboard Setup <version>.exe` and `dist-release/Prism Soundboard <version>.exe` are present and non-empty.

### Stage 3: Git Commit & Push
```powershell
git add .
$ver = (Get-Content package.json | ConvertFrom-Json).version
git commit -m "release: v$ver production build and updates"
git push origin main
```

### Stage 4: Draft Patch Notes, Tag & Publish Release
1. Review the commits and changes since the previous release tag:
   ```powershell
   $prevTag = (git tag --sort=-v:refname | Select-Object -First 1)
   git log "$prevTag..HEAD" --no-merges --oneline
   ```
2. Draft clear, user-facing markdown patch notes summarizing new features, UI updates, fixes, and performance improvements (grouped cleanly under headings or bullets), and write them to a temporary notes file (e.g. `$env:TEMP\prism-release-notes.md`).
3. Create and push the tag, then publish the GitHub Release with the patch notes:
   ```powershell
   $ver = (Get-Content package.json | ConvertFrom-Json).version
   git tag "v$ver"
   git push origin "v$ver"
   node scripts/github-release.js --notes-file "$env:TEMP\prism-release-notes.md"
   ```
   *(If `--notes-file` is omitted, `scripts/github-release.js` automatically falls back to `RELEASE_NOTES.md` or git commit history since the previous tag.)*
4. Remove the temporary notes file (`Remove-Item "$env:TEMP\prism-release-notes.md" -ErrorAction SilentlyContinue`) and confirm the release and patch notes are published on `https://github.com/fafaidot/Prism-Soundboard/releases`.
