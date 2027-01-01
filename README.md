# Code Visualiser

[![CI](https://github.com/sharon1999/Code-Visualiser/actions/workflows/ci.yml/badge.svg)](https://github.com/sharon1999/Code-Visualiser/actions/workflows/ci.yml)

Write JavaScript in the browser and watch it run one step at a time. Code Visualiser records the program's state at every step. It then animates the data structures your code builds, such as arrays with index pointers, stacks, queues, linked lists, binary trees, graphs and hash maps, so you can play, pause, scrub and step through the algorithm.

**Live demo: [code-visualiser-iota.vercel.app](https://code-visualiser-iota.vercel.app)**

![Code Visualiser stepping through a bubble sort with inline values, a breakpoint and the call stack](docs/demo.gif)

## What it does

- **Step-by-step execution.** Your code is instrumented and run in a sandbox, and a snapshot of every variable and heap object is taken at each step.
- **Automatic data-structure detection.** You don't add annotations. The analysis layer reads each snapshot and works out what every value is from its shape and name:
  - **Array:** with live index pointers such as `i`, `j`, `left`, `right` and `mid`
  - **Stack and queue:** arrays named like `stack`, `queue`, `dq` or `bfsQueue`
  - **Linked list:** objects with `val` or `data` plus `next`, with cycle detection
  - **Binary tree:** objects with `val` plus `left` and `right`
  - **Graph:** adjacency lists, where every property points to an array
  - **Hash map:** `Map` instances and plain objects used as dictionaries
  - **Variables:** an inspector for primitive values
- **Examples gallery.** The **Examples** button opens 22 standard algorithms in eight groups: sorting, searching, hashing, stacks and queues, linked lists, trees, graphs and dynamic programming. Each card shows the time complexity and which visualisations it uses. Pick one and it loads into the editor and runs straight away.
- **Animated visualisers.** Each structure has its own component, built with Framer Motion, so swaps, pushes and pointer moves animate between steps.
- **Playback controls.** Play and pause, step forward and back, scrub along the timeline, change the speed from 0.25× to 8×, and use keyboard shortcuts.
- **Debugger in the editor.** As you step, the editor works like a debugger:
  - **Current line:** the line that just ran is highlighted, with an arrow in the gutter.
  - **Inline values:** each line of the running function shows its variables' values, such as `i = 2, arr = [3, 5, 8]`, and values that changed this step turn amber. The **Inline values** button in the toolbar hides or shows them, and the app remembers your choice.
  - **Hover:** hover over a variable to see its type and full value.
  - **Breakpoints:** click left of a line number to set one, and Play pauses when it reaches that line.
  - **Call stack:** a panel lists the functions currently running, including each level of recursion.
- **Measured Big-O.** The Complexity tab calls one of your functions with inputs of growing size, counts the statements it runs, and fits the counts against O(1), O(log n), O(n), O(n log n), O(n²), O(n³) and O(2ⁿ). A chart shows each measurement and the best-fitting curve.
- **Monaco editor.** You get the same editor as VS Code, plus a console panel that shows `console.log` output and errors with line numbers.
- **Resizable layout.** You can drag the editor, visualisation and console panels to resize them.

## How it works

```mermaid
flowchart LR
    A[Monaco editor] -->|source| B[Parser<br/>Babel]
    B -->|AST| C[Transformer<br/>inject __capture hooks]
    C -->|instrumented JS| D[Executor<br/>Web Worker sandbox]
    D -->|heap snapshots| E[Snapshot recorder]
    E -->|timeline| F[(Redux store<br/>playback slice)]
    F --> G[Algorithm analyzer<br/>8 detectors]
    G -->|visualisation state| H[Visualization registry]
    H --> I[Animated visualisers]
    F <--> J[Playback engine<br/>play · step · scrub]
```

1. **Parse.** [`services/parser.ts`](src/services/parser.ts) turns the source into a Babel AST.
2. **Transform.** [`services/transformer.ts`](src/services/transformer.ts) walks the AST and inserts the instrumentation calls:
   - `__trackVar` and `__capture` after declarations, assignments and updates
   - `__capture` at the start of every loop iteration
   - `__enterScope` and `__exitScope` around function bodies, which builds the call stack

   A `WeakSet` guard stops nodes the transformer has just inserted from being visited again, so loops aren't instrumented forever.
3. **Execute.** [`services/executor.ts`](src/services/executor.ts) starts a new Web Worker for every run and stops it after a 5-second timeout. Inside the worker, [`worker/executor.worker.ts`](src/worker/executor.worker.ts) runs the code through `new Function`, with browser globals such as `window`, `document`, `fetch` and `localStorage` blocked. [`worker/heapSerialiser.ts`](src/worker/heapSerialiser.ts) turns live objects into a heap where objects refer to each other by reference ID (`@h1`, `@h2` and so on). This keeps shared references and cycles intact.
4. **Record.** [`services/snapshotRecorder.ts`](src/services/snapshotRecorder.ts) fills in source lines for each snapshot, checks the timeline and loads it into the Redux store.
5. **Analyse.** [`analysis/analyzer/AlgorithmAnalyzer.ts`](src/analysis/analyzer/AlgorithmAnalyzer.ts) runs every detector in [`analysis/detectors/`](src/analysis/detectors) on the current snapshot and caches the results for each snapshot.
6. **Render.** [`visualizers/VisualizationRenderer.tsx`](src/visualizers/VisualizationRenderer.tsx) looks up each result in a registry and draws the matching component. To add a new visualiser, register it once in [`registerAll.ts`](src/visualizers/registerAll.ts).
7. **Play back.** [`playback/PlaybackEngine.ts`](src/playback/PlaybackEngine.ts) moves through the timeline at the speed you choose. Its state lives in a Redux Toolkit slice.

### Project structure

```
src/
├── services/       parser, transformer, executor and snapshot recorder
├── worker/         Web Worker sandbox and heap serialiser
├── analysis/       algorithm analyzer, detectors and naming heuristics
├── visualizers/    one folder per data structure, plus the registry and renderer
├── playback/       playback engine, timeline, slider, speed and step controls
├── store/          Redux Toolkit slices: editor and playback
├── debugger/       editor debug view: inline values, hovers, breakpoints, call stack
├── complexity/     measured Big-O: input generators, step counting, curve fitting, chart
├── examples/       the Examples gallery and its catalog of standard algorithms
├── hooks/          useRunCode (the whole pipeline), usePlayback, useResizablePanel
└── components/     layout (toolbar, sidebar, panels) and the Monaco editor

server/             AI server (in progress): Node.js and Express, calls Claude or OpenAI, limits each visitor
```

## Getting started

You need **Node.js 20.19 or later (or 22.12 or later)** and npm. These are Vite 8's minimums.

```bash
git clone https://github.com/sharon1999/Code-Visualiser.git
cd Code-Visualiser
npm install
npm run dev
```

Open the URL Vite prints, usually http://localhost:5173. The quickest start is **Examples** in the toolbar: pick an algorithm and it runs straight away. Or paste your own code and press **Run**. For example:

```js
function bubbleSort(arr) {
  for (let i = 0; i < arr.length; i++) {
    for (let j = 0; j < arr.length - i - 1; j++) {
      if (arr[j] > arr[j + 1]) {
        const tmp = arr[j];
        arr[j] = arr[j + 1];
        arr[j + 1] = tmp;
      }
    }
  }
  return arr;
}

const nums = [5, 3, 8, 1, 9, 2];
bubbleSort(nums);
```

### Scripts

| Command              | What it does                                |
| -------------------- | ------------------------------------------- |
| `npm run dev`        | Starts the app and the AI server together, in one terminal |
| `npm run dev:web`    | Starts only the Vite dev server with hot reload |
| `npm run dev:server` | Starts only the AI server and restarts it when you edit it. Needs Node.js 22.18 or later, which runs TypeScript directly |
| `npm run start:server` | Starts the AI server for production |
| `npm run build`      | Type-checks with `tsc -b`, then builds into `dist/` |
| `npm run preview`    | Serves the production build locally         |
| `npm test`           | Runs the Vitest suite once                  |
| `npm run test:watch` | Runs Vitest in watch mode                   |
| `npm run lint`       | Lints with Oxlint                           |

### Debugging

1. Click left of a line number to set a breakpoint. A red dot appears, and you can click it again to remove it.
2. Press **Run**, then **Play** (or **Space**). Playback stops when it reaches a breakpoint line.
3. Read the values at the end of each line, or hover over a variable for its full value. Press **→** to step, or **Play** to go on to the next breakpoint.

The highlighted line is the one that **just ran**, so the values shown include its effect. If you edit the code, the debug view hides until you press Run again. Your breakpoints stay, and they move with their lines.

### Measuring Big-O

1. Open the **Complexity** tab under the editor.
2. Pick a function, and choose an input for each parameter: a random, sorted or reversed array, the size `n` itself, a random number or string, or a fixed JSON value. The app guesses from the parameter names, so `nums` gets a random array and `n` gets the size.
3. Press **Measure**. The function runs in its own Web Worker on sizes 1, 2, 3, … 16, then 24, 36, 54 and so on, up to 100,000. Growth stops early if one call passes 3 million steps, and the chart fills in as each size finishes.

The result names the best-fitting curve, how clearly it beat the next one, and how much the work grew when n roughly doubled. Big-O usually describes the worst case, so choose inputs that make the function work hardest. For example, a bubble sort with an early exit is O(n²) on random input but O(n) on sorted input, and a search should look for a value that isn't there. Search targets such as `target` default to -1 for this reason.

### Keyboard shortcuts

These work when focus is outside the editor.

| Key       | Action             |
| --------- | ------------------ |
| `Space`   | Play or pause      |
| `→` / `←` | Step forward or back |
| `Home`    | Jump to the first step |
| `End`     | Jump to the last step  |

## Tech stack

| Area           | Tools |
| -------------- | ----- |
| UI             | React 19, TypeScript, Tailwind CSS, Framer Motion, Lucide icons |
| Editor         | Monaco Editor (`@monaco-editor/react`) |
| State          | Redux Toolkit, React Redux |
| Code analysis  | Babel 8 (`@babel/parser`, `@babel/traverse`, `@babel/types`, `@babel/generator`) |
| Execution      | Web Workers with a `new Function` sandbox and a 5 s timeout |
| Tooling        | Vite 8, Vitest, Oxlint, PostCSS |

## Testing

The test suite has **299 tests in 20 files**. They cover the transformer, the heap serialiser, the playback engine and its Redux slice and selectors (including breakpoints), the algorithm analyzer, all eight detectors, the debugger's inline-value logic, and the Big-O curve fitting. The Big-O tests run real algorithms through the whole pipeline and check the result: bubble sort, merge sort, binary search, Two Sum, recursive Fibonacci, a triple loop and a constant-time lookup. Every program in the Examples gallery is also run through the real worker and analyser, and checked for its answer and the visualisations its card lists.

```bash
npm test
```

## Limitations

- Only JavaScript is supported for now.
- Stacks, queues and graphs are recognised partly by variable name. An array named `stack`, `queue` or `dq` is drawn as that structure, while an array named `items` is drawn as a plain array.
- A run stops after 5 seconds, so very long loops end early and report a timeout.
- Measured Big-O counts statements, not time. A built-in such as `sort()`, `includes()` or `slice()` counts as one step, so a loop that calls `includes()` measures as O(n) even though it is really O(n²). The result describes the inputs you chose, not every possible input.

## License

[MIT](LICENSE) © 2026 Sharon Antony
