#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT / "public" / "model-assets"
MANIFEST_PATH = MODEL_DIR / "model-manifest.json"

VOSK_MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-ko-0.22.zip"
SHERPA_DEFAULT_RELEASE_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.37/"
    "sherpa-onnx-wasm-simd-1.12.36-vad-asr-moonshine-v2-tiny-ko.tar.bz2"
)


def load_manifest() -> dict:
    if MANIFEST_PATH.exists():
        return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    return {"engines": {}}


def save_manifest(manifest: dict) -> None:
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def download(url: str, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(url, destination)


def prepare_vosk(manifest: dict) -> None:
    target_dir = MODEL_DIR / "vosk"
    archive_path = target_dir / "vosk-model-small-ko-0.22.zip"
    tar_path = target_dir / "vosk-model-small-ko-0.22.tar.gz"
    target_dir.mkdir(parents=True, exist_ok=True)

    if not archive_path.exists():
        print(f"Downloading Vosk model zip: {VOSK_MODEL_URL}")
        download(VOSK_MODEL_URL, archive_path)

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_path = Path(tmp_dir)
        with zipfile.ZipFile(archive_path) as zf:
            zf.extractall(tmp_path)

        extracted_root = next(tmp_path.iterdir())
        with tarfile.open(tar_path, "w:gz") as tf:
            tf.add(extracted_root, arcname=extracted_root.name)

    if archive_path.exists():
        archive_path.unlink()

    manifest.setdefault("engines", {}).setdefault("vosk", {})
    manifest["engines"]["vosk"].update(
        {
            "installed": True,
            "modelUrl": "./model-assets/vosk/vosk-model-small-ko-0.22.tar.gz",
            "notes": "vosk-browser용 tar.gz 모델이 준비되었습니다.",
        }
    )
    print(f"Prepared Vosk model at {tar_path}")


def prepare_sherpa(manifest: dict, archive_url: str | None) -> None:
    target_dir = MODEL_DIR / "sherpa"
    target_dir.mkdir(parents=True, exist_ok=True)

    required_runtime_files = [
        "sherpa-onnx-asr.js",
        "sherpa-onnx-wasm-main-vad-asr.js",
        "sherpa-onnx-wasm-main-vad-asr.wasm",
        "sherpa-onnx-wasm-main-vad-asr.data",
    ]
    installed = all((target_dir / file_name).exists() for file_name in required_runtime_files)

    if not installed:
        download_url = archive_url or SHERPA_DEFAULT_RELEASE_URL
        archive_path = target_dir / "sherpa-wasm-vad-asr-ko.tar.bz2"

        print(f"Downloading sherpa WASM pack: {download_url}")
        download(download_url, archive_path)

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            with tarfile.open(archive_path, "r:bz2") as tf:
                tf.extractall(tmp_path)

            extracted_root = next(tmp_path.iterdir())
            for item in extracted_root.iterdir():
                if item.is_file():
                    destination = target_dir / item.name
                    destination.write_bytes(item.read_bytes())

        if archive_path.exists():
            archive_path.unlink()

        installed = all((target_dir / file_name).exists() for file_name in required_runtime_files)

    downloaded_files = sorted(path.name for path in target_dir.iterdir() if path.is_file())
    notes = (
        "공식 prebuilt Korean Moonshine v2 tiny VAD+ASR wasm pack을 사용합니다. "
        "현재 자동 준비 빌드는 streaming zipformer + hotwords가 아니라 offline decode + 공통 사전 후처리 방식입니다."
    )

    (target_dir / "README.txt").write_text(
        "\n".join(
            [
                "Sherpa browser pack setup",
                "",
                "Current quick-test build uses the official prebuilt Korean Moonshine v2 tiny VAD+ASR wasm pack.",
                "",
                "Files expected in this directory:",
                "   - sherpa-onnx-asr.js",
                "   - sherpa-onnx-wasm-main-vad-asr.js",
                "   - sherpa-onnx-wasm-main-vad-asr.wasm",
                "   - sherpa-onnx-wasm-main-vad-asr.data",
                "",
                "The Moonshine model files and tokens are bundled inside sherpa-onnx-wasm-main-vad-asr.data.",
                "",
                "This is usable for browser-side sherpa testing on phone/tablet.",
                "It is not the same as a custom streaming zipformer + hotwords build.",
                "",
                "Reference:",
                "https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.37",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    manifest.setdefault("engines", {}).setdefault("sherpa", {})
    manifest["engines"]["sherpa"].update(
        {
            "installed": installed,
            "assetBase": "./model-assets/sherpa",
            "requiredFiles": required_runtime_files,
            "downloadedFiles": downloaded_files,
            "runtimeMode": "offline_moonshine_v2_tiny_ko",
            "notes": notes,
        }
    )
    print(f"Prepared sherpa WASM pack at {target_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare local model assets for the STT eval harness.")
    parser.add_argument(
        "--skip-vosk",
        action="store_true",
        help="Do not download and package the Vosk model.",
    )
    parser.add_argument(
        "--sherpa-wasm-base-url",
        default=None,
        help="Optional direct URL to a sherpa prebuilt VAD+ASR tar.bz2 asset.",
    )
    args = parser.parse_args()

    manifest = load_manifest()
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    if not args.skip_vosk:
        prepare_vosk(manifest)
    prepare_sherpa(manifest, args.sherpa_wasm_base_url)

    save_manifest(manifest)
    print(f"Updated {MANIFEST_PATH}")


if __name__ == "__main__":
    main()
