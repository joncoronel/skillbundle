# SkillBundle

Find the right AI coding skills, and check them before you install.

**Live at [skillbundle.dev](https://skillbundle.dev)**

SkillBundle is built on the [skills.sh](https://www.skills.sh/docs/api) API. The skill catalog and install counts come from skills.sh, and SkillBundle adds search, comparison, and a change history on top. It is free and needs no account.

<img width="1920" height="1440" alt="796_1x_shots_so" src="https://github.com/user-attachments/assets/5c9c8044-35e8-4751-b706-3a8ffed69e66" />

## Features

**Finding skills**

- Search the catalog and filter by publisher, description, official skills, install count, and skills whose install may fail.
- Browse the Popular, Trending, and Hot leaderboards, and a directory of official skills.
- Paste a GitHub repo to find skills that fit that codebase.
- Compare skills side by side.
- Select several skills and copy one install command.

**Checking them**

- An update history for each skill, with a diff of what changed.
- Install counts over time, and security audit results from skills.sh's audit partners.

## About the code

SkillBundle is a hosted app. The code is open so you can see how it works and suggest changes, but it isn't packaged for self-hosting: it depends on the skills.sh API and several hosted services (Convex, Typesense, Voyage AI).

Built with [TanStack Start](https://tanstack.com/start), [Convex](https://convex.dev), [Typesense](https://typesense.org), and [Voyage AI](https://voyageai.com), hosted on Cloudflare Workers. [docs/architecture.md](./docs/architecture.md) is the map of how it fits together.

## Contributing

Bug reports and ideas are welcome. [CONTRIBUTING.md](./CONTRIBUTING.md) covers running it locally and opening a pull request, and the [Code of Conduct](./CODE_OF_CONDUCT.md) applies to everyone taking part. To report a security issue, follow [SECURITY.md](./SECURITY.md) instead of opening an issue.

## Support

If SkillBundle is useful to you, you can support it through [GitHub Sponsors](https://github.com/sponsors/joncoronel).

## Acknowledgements

Skill data, install counts, and audit results come from the [skills.sh](https://skills.sh) API.

## License

[MIT](./LICENSE) © Jonathan Coronel
