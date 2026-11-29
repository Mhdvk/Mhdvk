# Self-hosted contribution graph setup

Copy these files into the root of the `Mhdvk/Mhdvk` repository, keeping the same paths:

- `README.md`
- `.github/workflows/contribution-graph.yml`
- `scripts/generate-contribution-graph.mjs`
- `assets/contribution-graph.svg`

Then commit and push. After the push, open the repository on GitHub, go to **Actions**, select **Update contribution graph**, and click **Run workflow** once.

The workflow uses the built-in `GITHUB_TOKEN` by default for visible contribution data. If you want private contributions counted too, add a repository secret named `GH_STATS_TOKEN` with a token that has `read:user`, and enable private contributions on your GitHub profile.

After the first successful run, `assets/contribution-graph.svg` will be replaced with your real graph and refreshed daily.
