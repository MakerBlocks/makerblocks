/**
 * OpenBlock / MakerBlocks: which part of the catalogue an imported extension's blocks could work in the simulation
 * (docs/design-simulation.md, "MakeCode extensions"). An extension brings blocks and code but no part. What is known of
 * it is compared with the parts the simulator has, best first: the same chip, the same I2C address, the same kind of
 * thing. Only the first of these speaks the extension's language for certain.
 */

/** Parts that are no module of their own: what a circuit is made of, or what feeds it. */
const NO_MODULES = ['basics', 'power', 'prototyping'];
/** How many parts are offered. */
const MOST = 3;
/** A keyword more parts than this have says nothing about one of them (`led`, `motor`). */
const COMMON = 6;
/** Words of the listing that do not tell what a part does. */
const VAGUE = ['wifi', 'alarm', 'capacitive'];
/** What the reasons count for: a chip outweighs everything else, an address and a shared kind add up. */
const WEIGHTS = {chip: 100, address: 3, named: 4, listed: 1, otherCategory: 0.3};

/** Names as they are compared: `HC-SR04`, `hcsr04` and `Hc Sr04` are one. */
const plain = text => String(text || '').toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Whether a text names a chip: its letters and digits in this order, whatever stands between them, and nothing right
 * before or after that would make it another chip (`VL53L0X` in `VL53L0X2`).
 * @param {string} text - the text
 * @param {string} chip - the chip
 * @returns {boolean} true when it does
 */
const namesChip = (text, chip) => {
    const letters = plain(chip);
    if (letters.length < 4) return false;
    const pattern = letters.split('').join('[-_ ]?');
    // CamelCase and file names join a chip to other words: only a digit or a letter that goes on from it counts
    return new RegExp(`(?:^|[^0-9a-z]|(?<=[a-z])(?=[A-Z0-9]))${pattern}(?![0-9])(?![a-z](?![a-z]))`, 'i').test(text);
};

/** The addresses a driver talks to: a number from 0x08 to 0x77 where the line is about I2C or an address. */
const addressesIn = code => {
    const found = new Set();
    String(code || '').split('\n')
        .filter(line => /i2c|addr/i.test(line))
        .forEach(line => {
            (line.match(/\b0x[0-9a-f]{2}\b/gi) || []).forEach(text => {
                const value = parseInt(text, 16);
                if (value >= 0x08 && value <= 0x77) found.add(value);
            });
        });
    return found;
};

const wordsOf = text => new Set(String(text || '').replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/));

/**
 * What an imported extension says about the hardware it is for.
 * @param {object} record - its pack record (`pack`, `blocks`, `driver`, `url`)
 * @param {?object} listing - the parts listing (`loadListing`), which knows many extensions by their repository
 * @returns {{names: string, code: string, chips: Array<string>, keywords: Set<string>, words: Set<string>,
 *   categories: Array<string>, addresses: Set<number>, usesI2c: boolean}} the evidence
 */
const evidenceOf = (record, listing) => {
    const {pack, blocks, driver, url} = record;
    const repository = (String(url || '').match(/github\.com\/([^/]+\/[^/#?]+)/i) || [])[1];
    const known = repository && listing ? listing.entries.filter(entry => (entry.sources || [])
        .some(({kind, repo}) => kind === 'makecode' && String(repo).toLowerCase() === repository.toLowerCase())) : [];
    const code = String(driver || '');
    const names = [pack.id, pack.name, pack.description, (repository || '').split('/')[1]]
        .concat(known.flatMap(({name, title, description}) => [name, title, description]))
        .filter(Boolean)
        .join('\n');
    const texts = ((blocks && blocks.categories) || []).flatMap(category => [category.name]
        .concat((category.blocks || []).map(block => block && block.text)))
        .filter(text => typeof text === 'string')
        .join('\n');
    return {
        names: `${names}\n${texts}`,
        code,
        chips: known.flatMap(({chips}) => chips || []),
        keywords: new Set(known.flatMap(({keywords}) => keywords || []).map(word => word.toLowerCase())),
        words: wordsOf(names),
        categories: known.map(({category}) => category),
        addresses: addressesIn(code),
        usesI2c: /\bi2c\b/i.test(code)
    };
};

/**
 * The parts that come closest to what an extension is for.
 * @param {object} evidence - what is known of it (`evidenceOf`)
 * @param {Array<object>} index - the parts (`buildPartsIndex`)
 * @param {function(string): boolean} isSimulated - whether the simulator has the part of an id
 * @param {?string} [target] - the board in use as a target of the listing (`targetOfBoard`): a
 *   part that cannot be on it is left out
 * @returns {Array<{part: string, name: string, reason: string, detail: ?string}>} at most three, best first;
 *   `reason` is `chip`, `address` or `kind`, `detail` the chip or the address (`0x29`)
 */
const closestParts = (evidence, index, isSimulated, target = null) => {
    const candidates = index.filter(({boards, category, definition, part}) => part && definition && isSimulated(part) &&
        definition.kind !== 'board' && !NO_MODULES.includes(category) &&
        !(target && boards && boards[target] === 'no'));
    const owners = {};
    candidates.forEach(({keywords}) => new Set(keywords).forEach(word => {
        owners[word] = (owners[word] || 0) + 1;
    }));
    const scored = candidates.map(({category, chips, i2cAddresses, keywords, name, part}) => {
        const chip = chips.find(each => evidence.chips.some(other => plain(other) === plain(each)) ||
            namesChip(evidence.names, each) || namesChip(evidence.code, each));
        const address = i2cAddresses.map(Number).find(each => evidence.addresses.has(each));
        // a word that few parts share says more, and one that the extension's own name has
        const isNamed = word => word.split(' ').every(each => evidence.words.has(each));
        const kind = keywords.filter(word => owners[word] <= COMMON && !VAGUE.includes(word))
            .reduce((sum, word) => sum + (((evidence.keywords.has(word) ? WEIGHTS.listed : 0) +
                (isNamed(word) ? WEIGHTS.named : 0)) / owners[word]), 0);
        const isElsewhere = evidence.categories.length > 0 && !evidence.categories.includes(category);
        const score = (chip ? WEIGHTS.chip : 0) + (kind * (isElsewhere ? WEIGHTS.otherCategory : 1)) +
            // sixteen addresses are a weaker sign than one
            (typeof address === 'number' ? WEIGHTS.address / i2cAddresses.length : 0);
        let reason = 'kind';
        let detail = null;
        if (chip) {
            reason = 'chip';
            detail = chip;
        } else if (typeof address === 'number') {
            reason = 'address';
            detail = `0x${address.toString(16).padStart(2, '0')
                .toUpperCase()}`;
        }
        return {part, name, reason, detail, score};
    });
    return scored.filter(({score}) => score > 0)
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .slice(0, MOST)
        .map(({part, name, reason, detail}) => ({part, name, reason, detail}));
};

export {addressesIn, closestParts, evidenceOf, namesChip};
