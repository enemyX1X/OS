# AAOS Windows setup installers

Run AAOS-SETUP.bat from the repository root. It opens a menu for optional local components.

- OCR models: downloads selected Tesseract tessdata_fast language files into %USERPROFILE%\.aaos\tessdata. Existing models are preserved. Supported codes in this release: eng, hin, deu, fra, spa.
- Ollama: uses Windows Package Manager (winget) to install the official Ollama.Ollama package after explicit confirmation. It does not automatically download an AI model.

The scripts require Windows and PowerShell. Downloads use HTTPS. Review prompts and source information before approving installation. AAOS does not silently install optional software or overwrite existing model files.

After installing OCR models, restart the local AAOS engine. Set AAOS_OCR_LANGS=eng+hin in the engine terminal to enable multiple languages for that session.

These scripts are intended to be run from a checked-out AAOS repository. Do not run a batch file from an untrusted source.
