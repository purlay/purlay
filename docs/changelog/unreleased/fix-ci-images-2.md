### Fixed

- **CI** — jobs that build nothing with BuildKit no longer pull it from Docker Hub, which refuses anonymous pulls at times; naming a release's image, the image copies and the two rehearsals are among them, #1867 (D-430)
