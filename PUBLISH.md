# Publish FB20 on GitHub Pages

The [live site](https://barrykoech.github.io/FB20/) uses the `/docs` folder on `main`. GitHub publishes that folder after a push that changes it. This keeps tests, source files and optional audio previews out of the site.

## Update the live build

Edit the source in the repository root and `js/`. Build with Node.js 24 or newer. No package install is required.

```sh
node tests/run.cjs
node build.cjs --docs
node tests/pages.cjs --verify-docs
```

Review the changes with `git status`. Include `docs/` and the edited source files in the same commit, then push to `main`. Check the deployment under [Actions](https://github.com/barrykoech/FB20/actions). The build uses relative links, content hashes and local fonts. It includes the licenses in `docs/LICENSES.txt`.

To preview the result locally, run `python3 -m http.server 8720 --directory docs --bind 127.0.0.1`. Open [the local preview](http://127.0.0.1:8720/). Press Control+C to stop.

## Configure a new repository

In **Settings → Pages → Build and deployment**, select **Deploy from a branch**, choose **main** and **/docs**, then save. See [GitHub's publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

For an optional automated build, copy [the example workflow](examples/pages.yml) to `.github/workflows/pages.yml` and switch the publishing source to **GitHub Actions**. That workflow runs the tests, builds `dist/` with `node build.cjs --pages` and publishes the verified output. It requires permission to add workflows.
