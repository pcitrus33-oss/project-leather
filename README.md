# Photography by William

The public, **view-only** website: a front page, a globe, and a page of photos for every place visited.
Nothing can be uploaded or changed on it. It lives only on the `gh-pages` branch, and GitHub Pages
publishes this branch's `docs` folder.

You add and edit photos in the main project (the `main` branch, on your computer), then publish them from here.

## Updating the site

**1. Change your photos as usual** in the main project: `npm run dev`, then http://localhost:5173.
That's also where you pick the front page's photos (open a photo → menu → **Add to front page**).

**2. Open a terminal in this folder** (the `cd` line matters: the main project is a different folder):

```
cd "D:\Photography by William"
npm run update
```

This copies your latest photos and details, and rebuilds the site. It only reads your photo library.

**3. Look it over** before anyone else can:

```
npm run preview
```

Open the address it prints. Stop it with `Ctrl+C`.

**4. Publish:**

```
npm run go-live
```

The site updates a minute or two later. If it says "nothing to commit", there was nothing new to publish.

Deleting a photo in the main project removes it from the site at the next update, but copies stay in the
branch's history on GitHub. Think before publishing anything you may want to take back.

## What gets published

| Published | Never published |
|---|---|
| Resized photos (up to 2048 px) | Original files |
| Titles, stories and place names | Hidden camera details (EXIF, including GPS) |
| The spot of each place you tagged | The photo database itself |

## Other changes

- **The name:** `client/src/lib/siteTitle.ts` and `client/index.html`. Renaming it in the main project doesn't change it here.
- **Design or code changes:** edit the files in `client/src` on this branch, then do steps 2 to 4. Also commit the
  code itself: `git add -A`, then `git commit -m "What changed"`, before `npm run go-live`.
- **A new feature from `main`** doesn't arrive by itself, because the editing code was removed here. It has to be
  brought over by hand; don't merge the branches without checking the result.
- **The web address** contains the GitHub repository's name. If you rename the repository, run
  `git remote set-url origin <new address>`, then steps 2 to 4.
- **A web address of your own:** set it under Settings → Pages on GitHub, put a file named `CNAME` containing the address in
  `client/public`, and build with `SITE_BASE` set to `/`.

## Setting it up again

On a new computer you need [Node.js](https://nodejs.org) 24 or newer, the main project with its `data` folder, and then:

```
cd "D:\<main project folder>"
git worktree add "D:\Photography by William" gh-pages
cd "D:\Photography by William"
npm install
```

GitHub Pages settings (repository → Settings → Pages): **Deploy from a branch**, branch **gh-pages**, folder **/docs**.
