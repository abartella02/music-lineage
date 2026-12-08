# imports

Local, gitignored candidate data. The only file tracked here is this README.

Place the 2021 ICM Problem D `influence_data.csv` at `imports/influence_data.csv`,
then run:

```bash
npm run graph:import
```

The file is AllMusic-derived. It is used only to discover candidate artists and
edges, never bundled into the app or written to the tracked curated snapshots.
Imported edges are drafts until `graph:publish` promotes the playable core.
`db:export` writes a private backup to `exports/`, which is gitignored.
