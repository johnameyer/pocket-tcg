<h1 align="center">@cards-ts/pocket-tcg</h1>

<div align="center">

[![Github CI](https://img.shields.io/github/actions/workflow/status/johnameyer/pocket-tcg/ci.yml?logo=github)](https://github.com/johnameyer/pocket-tcg/actions)
[![GitHub Last Commit](https://img.shields.io/github/last-commit/johnameyer/pocket-tcg?logo=github)](https://github.com/johnameyer/pocket-tcg)
</div>

A trading card game battle engine in TypeScript, built on the [cards-ts framework](https://github.com/johnameyer/cards-ts). It implements the rules of play (setup, turns, energy, attacks, evolution, abilities, tools, stadiums, special conditions, knockouts and points) and lets you describe cards as plain data. It is intended for research into gameplay strategy, such as bots and simulations.

It deliberately contains **no card data**: no real card names or definitions. You supply cards through a `CardRepository`. Card data is kept in a separate game-data package.

Most of it was written with generative AI. It has test coverage, but bugs are still possible.

## Related projects

- [cards-ts](https://github.com/johnameyer/cards-ts): the framework this engine is built on (state machine, controllers, handlers, CLI presenter). Its [wiki](https://github.com/johnameyer/cards-ts/tree/master/wiki) explains the architecture.
- [pocket-tcg-deck-simulations](https://github.com/johnameyer/pocket-tcg-deck-simulations): runs many games between decks and reports win rates, using this engine plus a game-data export.
- [ismcts](https://github.com/johnameyer/ismcts): an information set Monte Carlo tree search player for cards-ts games, used by the simulations.

## Quickstart

The package is not published to npm yet. Depend on it from git (`"@cards-ts/pocket-tcg": "github:johnameyer/pocket-tcg#<commit>"`), or clone and build it:

```bash
pnpm install
pnpm run build
```

Define a few cards, then run a game between two built-in bots:

```typescript
import { CardRepository, gameFactory, type CreatureData, type SupporterData } from '@cards-ts/pocket-tcg';

const creatures: Record<string, CreatureData> = {
    'ember-pup': {
        templateId: 'ember-pup',
        name: 'Ember Pup',
        type: 'fire',
        weakness: 'water',
        maxHp: 60,
        retreatCost: 1,
        attacks: [{
            name: 'Singe',
            damage: 20,
            energyRequirements: [{ type: 'fire', amount: 1 }],
            effects: [{ type: 'status', condition: 'burn', target: { type: 'contextual', reference: 'defender' } }],
        }],
    },
};

const supporters: Record<string, SupporterData> = {
    'field-notes': {
        templateId: 'field-notes',
        name: 'Field Notes',
        effects: [{ type: 'draw', amount: { type: 'constant', value: 2 } }],
    },
};

// CardRepository(creatures, supporters, items, tools, stadiums): each argument is a Record keyed by templateId
const factory = gameFactory(new CardRepository(creatures, supporters));

const deck = [ ...Array(16).fill('ember-pup'), ...Array(4).fill('field-notes') ];
const driver = factory.getGameDriver(
    [ factory.getDefaultBotHandlerChain(), factory.getDefaultBotHandlerChain() ],
    { initialDecks: [ deck, deck ], playerEnergyTypes: [[ 'fire' ], [ 'fire' ]], maxHandSize: 10, maxTurns: 30 },
    [ 'Alice', 'Bob' ],
);

await driver.start();
```

Use `factory.getIntermediaryHandlerChain(intermediary)` in place of a bot to seat a human player. [`src/start.ts`](src/start.ts) shows how to do that with the cards-ts command-line presenter.

### Command line

`node dist/start.js --help` lists the CLI options (`--maxHandSize`, `--maxTurns`, `--name`). The CLI starts with an empty card repository and empty decks, so on its own it cannot get past setup. It is a template for wiring in your own cards, not a playable game.

## Key concepts

Card definitions are plain, serializable data. The TypeScript types are the reference: each type in [`src/repository/`](src/repository/) has JSDoc with examples. The package root re-exports what [`src/repository/index.ts`](src/repository/index.ts) lists, plus `gameFactory`, `IntermediaryHandler` and a few handler-data types (see [`src/index.ts`](src/index.ts)).

- **Cards**: [`card-types.ts`](src/repository/card-types.ts) defines `CreatureData`, `SupporterData`, `ItemData`, `ToolData` and `StadiumData`. Creatures have HP, a type, an optional weakness, a retreat cost, attacks, an optional ability, and an evolution `stage` / `previousStageName`. They can also have `ex` / `mega` attributes, which award more points when the creature is knocked out.
- **Effects**: [`effect-types.ts`](src/repository/effect-types.ts) defines what a card *does*, as a discriminated union on `type` (for example `hp`, `draw`, `status`, `energy-attach`, `search`, `switch`). Effects can be combined with `conditional-delegation`, `choice-delegation`, `try-then` and `delayed`.
- **Passives**: a `{ type: 'passive', modifier }` effect registers a lasting modifier, such as damage reduction or boost, HP bonus, retreat cost change, or blocking attacks, card plays or energy attachment. Passives last for a [`Duration`](src/repository/duration-types.ts) (`until-end-of-turn`, `until-end-of-next-turn`, `while-in-play`). Tools and stadiums with no trigger hold passives only.
- **Triggers**: the `Trigger` union in `card-types.ts` controls when an ability or tool fires (manual, passive, on-play, damaged, start or end of turn, and others). `TriggerContextualRefs` decides which contextual targets each trigger can use. For example, `'defender'` is valid in attack effects and `'attacker'` in `damaged` triggers. The compiler checks this.
- **Targets**: [`targets/`](src/repository/targets/) says *what* an effect applies to. Targets can be fixed (`self`/`opponent` active), contextual, chosen by a player (`single-choice` / `multi-choice`), or `all-matching` some [criteria](src/repository/criteria/). Card, energy and choice targets follow the same pattern.
- **Values**: [`effect-value-types.ts`](src/repository/effect-value-types.ts) covers every numeric amount. A value can be a constant, a coin flip, a count of cards, energy or damage, an arithmetic combination, or a conditional or comparison.

Effects are carried out by the handlers in [`src/effects/handlers/`](src/effects/handlers/). Each effect type maps to one handler in a type-checked map in `effect-handlers-map.ts`. The `CardRepository` is in [`card-repository.ts`](src/repository/card-repository.ts).

## Development

```bash
pnpm install
pnpm run build   # compile to dist/
pnpm run lint    # eslint
pnpm test        # type-check specs, then run mocha
pnpm test -- --grep 'Target'   # run matching tests only
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint, build and test on Node 20. Before contributing, read [AGENTS.md](AGENTS.md), which covers the project layout, architecture rules (controllers, handlers, event handler), naming, and testing conventions.

## Versioning

We use [SemVer](http://semver.org/) for versioning. The package is pre-release (`0.0.x`) and has no tagged versions yet. See the [tags on this repository](https://github.com/johnameyer/pocket-tcg/tags).

## License

[MIT](LICENSE)

## Authors

* **John Meyer** - *Initial work* - [johnameyer](https://github.com/johnameyer)

See also the list of [contributors](https://github.com/johnameyer/pocket-tcg/contributors) who participated in this project.
