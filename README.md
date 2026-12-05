# Handform Studio for GitHub

Create synthetic, labeled images of posed 3D hands. Open the studio on GitHub Pages to edit a pose, capture a hand, and download a dataset in your browser. An optional GitHub Actions workflow uses the same renderer for unattended batches.

## Push this edition

Create an empty **public** GitHub repository to use GitHub Pages on the Free plan. [GitHub Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

For the website alone, you can use **Add file → Upload files** on GitHub. Drag the entire `docs` folder into the repository root, commit it, then follow the Pages settings below.

To push the complete edition, open a terminal in the extracted `handform-github` folder (the one containing this README, `docs`, `scripts`, and `.github`). Replace OWNER and REPOSITORY below with your GitHub account and repository name.

```sh
git init -b main
git add .
git commit -m "Add Handform Studio dataset generator"
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin main
```

## Use the interactive studio

1. In **Settings → Pages**, select **Deploy from a branch**, choose **main** and **/docs**, then **Save**. After deployment, use **Visit site**. [GitHub Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
2. Pick a preset, pose the joints manually, or open **Live Hand** to capture a pose from a camera or hand photo. Camera capture requires browser permission.
3. Click **Generate dataset** in the studio, or **Automatic bulk export** in Live Hand. Select 1–1,000 images, one or both hands, size, backgrounds, and lighting. Choose **Export images** to download the PNGs, `labels.csv`, and `manifest.json` in a ZIP. Each interactive export uses the current gesture. A manually edited pose has the class `custom`; a tracked pose has the class `captured`.

The interactive edition renders in a WebGL 2 browser. Python-backed prompt generation, diffusion backgrounds, gesture recognition and finger counting are available in the original desktop setup. The Pages edition uses local browser tracking and solid-color backgrounds for bulk datasets.

For a local preview, run the command below in the repository folder and open `http://localhost:8000/`.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

## Optional batch generation with GitHub Actions

1. In your repository, open **Actions → Generate dataset → Run workflow**. The workflow file must be on the default branch.
2. Select a gesture or **all**, set the number of images **per gesture**, choose an image size and a seed, and click **Run workflow**. The defaults produce 60 images (10 per gesture) at 512 × 512.
3. Open the completed run and download **handform-dataset.zip** from **Artifacts**. The artifact is retained for seven days. You can run this workflow before enabling Pages.

The six classes are open palm (`open`), fist, point, peace, thumbs-up, and relaxed. The runner renders one right hand per image and balances the selected age, appearance, lighting, and color groups within each gesture. Each gesture uses the supplied seed, so the classes share the same sampling plan. Larger batches and higher resolutions need more memory and runner time.

The archive contains a root `labels.csv` with a `gesture` class and an archive-relative `filename` for every PNG. For example, filter the CSV to `gesture == peace` to select the peace-sign images. Each gesture directory contains its own `images/` and `manifest.json` with joint settings, seed, and per-image render metadata. Manifest paths are relative to that gesture directory. These labels describe synthetic renders of a shared hand rig.

## Bundled assets

Third-party notices for the WebXR hand model and Inter font are in `docs/assets/`. Three.js and MediaPipe Tasks Vision notices are in `docs/vendor/`. Live Hand uses Google's [Hand Landmarker model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task).
