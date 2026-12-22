# Hoshi

<p align="center">
  <img src="src/assets/app-logo.png" alt="Hoshi logo" width="120" onerror="this.style.display='none'"/>
</p>

<p align="center">
  <strong>A standalone desktop studio for ComfyUI, built for Anima and MOSS-Image.</strong>
</p>

<p align="center">
  <a href="https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.43.0"><img src="https://img.shields.io/badge/ComfyUI-%3E%3D%20v0.43.0-blue.svg?style=flat-square" alt="ComfyUI >= v0.43.0"/></a>
  <img src="https://img.shields.io/badge/Tauri-v2-orange.svg?style=flat-square" alt="Tauri v2"/>
  <img src="https://img.shields.io/badge/Vue-v3-emerald.svg?style=flat-square" alt="Vue 3"/>
  <img src="https://img.shields.io/badge/TailwindCSS-v4-38bdf8.svg?style=flat-square" alt="Tailwind CSS v4"/>
  <img src="https://img.shields.io/badge/License-GPLv3-blue.svg?style=flat-square" alt="License"/>
</p>

<p align="center">
  <img src="screenshot/banner.png" alt="Hoshi Studio" />
</p>

> **Work in Progress**: Hoshi is currently under active development. Features and interfaces are subject to change, and you may encounter bugs or incomplete functionality.

## Overview

**Hoshi** is a desktop frontend for ComfyUI aimed at creators who want to generate images with the **[Anima](https://huggingface.co/circlestone-labs/Anima)** model family and **MOSS-Image** without building or maintaining node graphs. It launches and supervises your local ComfyUI, builds the workflow graph for you on every run, and wraps generation, post-processing, model management and reference browsing in one studio-style window.

Hoshi is a Tauri v2 (Rust) + Vue 3 application. It talks to ComfyUI over its normal HTTP/WebSocket API plus a small bridge custom node that Hoshi installs automatically.

## Features

### Generate

- **Workflow Generator:** txt2img and img2img for Anima and MOSS-Image, plus Anima inpainting with a built-in mask painter and prompt-based image editing for MOSS-Image. Each model profile keeps its own generation settings, with resolution presets, sampler and scheduler selection, seed control and variation seeds.
- **MOSS-Image layouts:** draw, move and resize boxes for objects, characters and exact text, with a scene caption and a description for each box. Layout drafts can come from Maya or the prompt enhancer.
- **Prompting:** tag autocomplete from a Danbooru tag CSV you drop into the app's `tags` folder (it works without ComfyUI running), prompt chips, weight hotkeys, find-in-prompt and negative prompt bundles. `{a|b}` dynamic prompts and `__wildcards__` from the app's `wildcards` folder are resolved from the seed.
- **LoRA chain:** stack LoRAs with their own strength each, and pull trigger words from Civitai sidecars or safetensors metadata.
- **Pipeline stages:** an optional FaceDetailer pass, Ultimate SD Upscale, plain model upscaling and a PostFX pipeline with adjust and style stages. Anima gets its own model transforms (AuraFlow sampling, RenormCFG, CacheDiT, LLLite). MOSS-Image gets skip layer guidance, temporal score rescaling, AuraFlow sampling, Spectrum acceleration and the built-in accelerators (MG-Cache with calibration, guidance interval, text embedder cache, progressive resolution).
- **Live output:** streaming latent previews, progress, batch queueing, generation history with "reuse settings", and the elapsed-time HUD.

### Post-process

- **Upscaler:** a standalone upscale-model or Ultimate SD Upscale tool with a before and after comparison.
- **Face Detailer:** run the Impact Pack detailer on any image.
- **Remove Background:** RMBG and BiRefNet modes with mask settings.
- **WD Tagger:** turn an image into a ready-to-use tag prompt.

### Browse

- **Booru Gallery:** Danbooru, Gelbooru, Safebooru, AI Tag, yande.re and Konachan, with per-site credentials, tag autocomplete, a post inspector and a built-in Cloudflare verification window.
- **Animadex:** explore characters and artists, and send their tags straight to the prompt.
- **Character Helper:** build a character prompt offline from Danbooru tag statistics, with a character's usual look, dice that roll outfit, pose and scene from real pictures, locks and must-include tags. The configured AI model can turn the built tags into natural language. It also has a section on the Generation page and a tool for Maya. Build the dataset once in Settings > Character Helper. The build downloads about 4 GB into a temporary folder you choose and keeps a database of about 13 MB.
- **Civitai:** browse models, inspect versions and samples, and download files with a background download manager. It also takes direct links, such as Hugging Face files, and saves into a folder you pick.
- **Danbooru Wiki:** read tag wikis in the app, with pinned pages and DText rendering.

### Manage

- **Gallery:** an indexed output viewer with thumbnails, metadata search (`model:` filters, tags), A/B compare modes and a lightbox inspector.
- **Library:** prompt presets, LoRA presets and character entries, with thumbnails and notes the assistant can read.
- **Model Manager:** indexes every ComfyUI model folder (including `extra_model_paths.yaml`), hashes files, syncs metadata and previews from Civitai, checks for updates and manages preview images. Drop model files from File Explorer onto a folder to move them in and sync them.
- **Embedded ComfyUI editor:** the full ComfyUI frontend inside Hoshi, with one click to "open this generation as a workflow".
- **Server terminal:** start and stop ComfyUI with your Python and arguments, with ANSI-colored log streaming and a log drawer on every page.

### Maya, the AI assistant

An OpenRouter-powered image-prompt engineer for drafting, refining, reviewing and troubleshooting prompts. Maya shares one prompt engine with the inline enhancer, adapting to Anima tags and hybrids or MOSS-Image captions and layout drafts. The engine receives the selected diffusion model, canvas size and generation mode, preserves the user's visual intent, and keeps reference material separate from instructions.

Drafts stay in chat. Maya can inspect the studio, research characters, and apply requested prompt edits. It starts image generation only when explicitly requested, using the existing approval or Auto-Apply setting. Assistant and enhancer preferences remain separate for each model profile.

## Screenshots

### Workflow Generator

Intuitive controls for Anima and MOSS-Image generation, prompt autocomplete, LoRA stacking, and live execution previews.

![Workflow Generator](screenshot/generation.png)

### MOSS-Image Layout Control

Draw, move, and resize bounding boxes for characters, objects, and exact text with regional captions and scene conditioning.

![MOSS-Image Layout Control](screenshot/layout.png)

### MOSS-Image Generation Result

Generation output adhering precisely to regional layout placements and prompt descriptions.

![MOSS-Image Generation Result](screenshot/moss.png)

### Civitai Model Browser

Browse models, inspect versions and preview samples, with background download management.

![Civitai Model Browser](screenshot/civitai.png)

## Requirements

### ComfyUI

- **[v0.43.0](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.43.0) or later.** Hoshi starts ComfyUI with `--enable-cors-header` and injects its bridge node (`custom_nodes/comfyui-koharu-bridge`) before every launch, so there is nothing to install by hand.

### Models

- Hoshi supports the **[Anima](https://huggingface.co/circlestone-labs/Anima)** family and **MOSS-Image**. Select the matching model profile in the Generation Studio and choose its diffusion model, text encoder and VAE. Other architectures may run but are not supported.

### External custom nodes

Generated graphs use nodes from these packs. Install them into your ComfyUI `custom_nodes/` directory (licences in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)):

- [ComfyUI-WD-Timm-Tagger](https://github.com/bedovyy/ComfyUI-WD-Timm-Tagger)
- [ComfyUI_UltimateSDUpscale](https://github.com/ssitu/ComfyUI_UltimateSDUpscale)
- [ComfyUI-Impact-Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack)
- [ComfyUI-Impact-Subpack](https://github.com/ltdrdata/ComfyUI-Impact-Subpack)
- [ComfyUI-RMBG](https://github.com/1038lab/ComfyUI-RMBG)
- [ComfyUI-Spectrum-MOSS](https://github.com/Rkkss/ComfyUI-Spectrum-MOSS)

## Install

Windows builds are published on the [Releases](https://github.com/KidiXDev/hoshi/releases) page as an NSIS installer (`Hoshi_<version>_windows_x64-setup.exe`) and a portable zip (`Hoshi_<version>_windows_x64_portable.zip`). The Settings → About page can check for updates.

On first run, open **Settings → ComfyUI** and point Hoshi at your ComfyUI folder (or portable root) and Python executable, then start the server from the titlebar.

## Development

### Prerequisites

- [Bun](https://bun.sh)
- [Rust & Cargo](https://www.rust-lang.org/tools/install) (stable)
- [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS

## License

This project is licensed under the [GNU General Public License, version 3](LICENSE).

Third-party code, data and required custom nodes are listed with their licences in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
