/**
 * Example programs
 *
 * Standard algorithms the user can load from the Examples gallery. Each one is
 * written so the visualisers pick it up: stacks are named `stack`, queues
 * `queue`, adjacency lists `graph`, list nodes have `val`/`next`, tree nodes
 * `val`/`left`/`right`, and index variables use pointer names (`i`, `lo`, …).
 * Plain number values avoid pointer names so they are not drawn as indices.
 *
 * `shows` lists the visualisations each example produces; a test runs every
 * example through the real pipeline and checks them.
 */

export type ExampleCategory =
  | "Sorting"
  | "Searching"
  | "Hashing"
  | "Stacks & queues"
  | "Linked lists"
  | "Trees"
  | "Graphs"
  | "Dynamic programming";

export const EXAMPLE_CATEGORIES: ExampleCategory[] = [
  "Sorting",
  "Searching",
  "Hashing",
  "Stacks & queues",
  "Linked lists",
  "Trees",
  "Graphs",
  "Dynamic programming",
];

/** A visualisation an example produces. */
export type ExampleVisual =
  | "array"
  | "pointers"
  | "hash map"
  | "stack"
  | "queue"
  | "linked list"
  | "tree"
  | "graph";

export interface Example {
  id: string;
  title: string;
  category: ExampleCategory;
  /** One sentence: what to watch for. */
  description: string;
  /** Time complexity, e.g. "O(n log n)". */
  time: string;
  /** Extra space, e.g. "O(1)". */
  space: string;
  shows: ExampleVisual[];
  code: string;
}

export const EXAMPLES: Example[] = [
  // ── Sorting ─────────────────────────────────────────────────────────────────
  {
    id: "bubble-sort",
    title: "Bubble sort",
    category: "Sorting",
    description: "Neighbours swap until the largest values bubble to the end.",
    time: "O(n²)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Bubble sort: neighbours swap until the largest values bubble to the end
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
console.log(nums);
`,
  },
  {
    id: "selection-sort",
    title: "Selection sort",
    category: "Sorting",
    description: "Find the smallest remaining value and move it to the front.",
    time: "O(n²)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Selection sort: find the smallest remaining value, move it to the front
function selectionSort(arr) {
  for (let i = 0; i < arr.length - 1; i++) {
    let minIdx = i;
    for (let j = i + 1; j < arr.length; j++) {
      if (arr[j] < arr[minIdx]) minIdx = j;
    }
    const tmp = arr[i];
    arr[i] = arr[minIdx];
    arr[minIdx] = tmp;
  }
  return arr;
}

const nums = [29, 10, 14, 37, 13];
selectionSort(nums);
console.log(nums);
`,
  },
  {
    id: "insertion-sort",
    title: "Insertion sort",
    category: "Sorting",
    description: "Each value slides left until it sits in the sorted part.",
    time: "O(n²)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Insertion sort: each value slides left into the sorted part
function insertionSort(arr) {
  for (let i = 1; i < arr.length; i++) {
    const key = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = key;
  }
  return arr;
}

const nums = [12, 11, 13, 5, 6];
insertionSort(nums);
console.log(nums);
`,
  },
  {
    id: "quick-sort",
    title: "Quick sort",
    category: "Sorting",
    description: "Partition around a pivot, then sort each side recursively.",
    time: "O(n log n) avg",
    space: "O(log n)",
    shows: ["array", "pointers"],
    code: `// Quick sort (Lomuto partition): smaller values go left of the pivot
function partition(arr, lo, hi) {
  const pivotValue = arr[hi];
  let i = lo;
  for (let j = lo; j < hi; j++) {
    if (arr[j] < pivotValue) {
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
      i++;
    }
  }
  const tmp = arr[i];
  arr[i] = arr[hi];
  arr[hi] = tmp;
  return i;
}

function quickSort(arr, lo, hi) {
  if (lo >= hi) return;
  const mid = partition(arr, lo, hi);
  quickSort(arr, lo, mid - 1);
  quickSort(arr, mid + 1, hi);
}

const nums = [10, 7, 8, 9, 1, 5];
quickSort(nums, 0, nums.length - 1);
console.log(nums);
`,
  },
  {
    id: "merge-sort",
    title: "Merge sort",
    category: "Sorting",
    description: "Split in half, sort each half, then merge the two sorted halves.",
    time: "O(n log n)",
    space: "O(n)",
    shows: ["array", "pointers"],
    code: `// Merge sort: split in half, sort each half, merge them back together
function merge(a, b) {
  const merged = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] <= b[j]) {
      merged.push(a[i]);
      i++;
    } else {
      merged.push(b[j]);
      j++;
    }
  }
  while (i < a.length) merged.push(a[i++]);
  while (j < b.length) merged.push(b[j++]);
  return merged;
}

function mergeSort(arr) {
  if (arr.length <= 1) return arr;
  const mid = Math.floor(arr.length / 2);
  const leftHalf = mergeSort(arr.slice(0, mid));
  const rightHalf = mergeSort(arr.slice(mid));
  return merge(leftHalf, rightHalf);
}

const nums = [38, 27, 43, 3, 9, 82];
const sorted = mergeSort(nums);
console.log(sorted);
`,
  },

  // ── Searching ───────────────────────────────────────────────────────────────
  {
    id: "binary-search",
    title: "Binary search",
    category: "Searching",
    description: "Halve the search range each step: watch lo, mid and hi close in.",
    time: "O(log n)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Binary search: the range [lo, hi] halves every step
function binarySearch(arr, target) {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (arr[mid] === target) return mid;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

const nums = [1, 3, 5, 7, 9, 11, 13, 15, 17];
const found = binarySearch(nums, 13);
console.log("found at index", found);
`,
  },
  {
    id: "two-pointers",
    title: "Two pointers: pair sum",
    category: "Searching",
    description: "In a sorted array, move left or right inward until the pair adds up.",
    time: "O(n)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Two pointers: find two numbers in a sorted array that add up to target
function pairSum(arr, target) {
  let left = 0;
  let right = arr.length - 1;
  while (left < right) {
    const sum = arr[left] + arr[right];
    if (sum === target) return [left, right];
    if (sum < target) left++;
    else right--;
  }
  return [];
}

const nums = [1, 2, 4, 6, 8, 11, 15];
const pair = pairSum(nums, 14);
console.log(pair);
`,
  },
  {
    id: "sliding-window",
    title: "Sliding window",
    category: "Searching",
    description: "Slide a fixed-size window: add the new value, drop the old one.",
    time: "O(n)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Sliding window: largest sum of windowSize consecutive numbers
function maxWindowSum(arr, windowSize) {
  let windowSum = 0;
  for (let i = 0; i < windowSize; i++) windowSum += arr[i];
  let best = windowSum;
  for (let end = windowSize; end < arr.length; end++) {
    const start = end - windowSize + 1;
    windowSum += arr[end] - arr[start - 1];
    best = Math.max(best, windowSum);
  }
  return best;
}

const nums = [2, 1, 5, 1, 3, 2, 7, 1];
const best = maxWindowSum(nums, 3);
console.log("best sum:", best);
`,
  },

  // ── Hashing ─────────────────────────────────────────────────────────────────
  {
    id: "two-sum",
    title: "Two Sum",
    category: "Hashing",
    description: "Remember each number in a Map until its partner shows up.",
    time: "O(n)",
    space: "O(n)",
    shows: ["array", "hash map"],
    code: `// Two Sum: remember each number until its partner shows up
function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
  return [];
}

const nums = [11, 15, 3, 8, 2, 6];
const answer = twoSum(nums, 9);
console.log(answer);
`,
  },
  {
    id: "first-unique",
    title: "First unique character",
    category: "Hashing",
    description: "Count every character, then find the first one seen only once.",
    time: "O(n)",
    space: "O(1)",
    shows: ["hash map"],
    code: `// First unique character: count first, then scan again
function firstUnique(str) {
  const counts = {};
  for (const ch of str) {
    counts[ch] = (counts[ch] || 0) + 1;
  }
  for (let i = 0; i < str.length; i++) {
    if (counts[str[i]] === 1) return i;
  }
  return -1;
}

const where = firstUnique("swiss cheese");
console.log("first unique at index", where);
`,
  },

  // ── Stacks & queues ─────────────────────────────────────────────────────────
  {
    id: "valid-parentheses",
    title: "Valid parentheses",
    category: "Stacks & queues",
    description: "Push every opener; each closer must match the top of the stack.",
    time: "O(n)",
    space: "O(n)",
    shows: ["stack", "hash map"],
    code: `// Valid parentheses: every closer must match the opener on top of the stack
function isValid(s) {
  const stack = [];
  const pairs = { ")": "(", "]": "[", "}": "{" };
  for (const ch of s) {
    if (ch === "(" || ch === "[" || ch === "{") {
      stack.push(ch);
    } else if (stack.pop() !== pairs[ch]) {
      return false;
    }
  }
  return stack.length === 0;
}

const result = isValid("{[()()]}");
console.log("valid?", result);
`,
  },
  {
    id: "next-greater",
    title: "Next greater element",
    category: "Stacks & queues",
    description: "A monotonic stack holds indices still waiting for a bigger value.",
    time: "O(n)",
    space: "O(n)",
    shows: ["array", "stack"],
    code: `// Next greater element: the stack holds indices still waiting for an answer
function nextGreater(nums) {
  const answer = new Array(nums.length).fill(-1);
  const stack = [];
  for (let i = 0; i < nums.length; i++) {
    while (stack.length > 0 && nums[stack[stack.length - 1]] < nums[i]) {
      const waiting = stack.pop();
      answer[waiting] = nums[i];
    }
    stack.push(i);
  }
  return answer;
}

const nums = [4, 5, 2, 10, 8];
const answer = nextGreater(nums);
console.log(answer);
`,
  },

  // ── Linked lists ────────────────────────────────────────────────────────────
  {
    id: "reverse-list",
    title: "Reverse a linked list",
    category: "Linked lists",
    description: "Flip each next pointer while walking the list once.",
    time: "O(n)",
    space: "O(1)",
    shows: ["linked list"],
    code: `// Reverse a linked list: flip each next pointer as you walk
function reverseList(head) {
  let prev = null;
  let curr = head;
  while (curr) {
    const nxt = curr.next;
    curr.next = prev;
    prev = curr;
    curr = nxt;
  }
  return prev;
}

const head = { val: 1, next: { val: 2, next: { val: 3, next: { val: 4, next: null } } } };
const reversed = reverseList(head);
console.log("new head:", reversed.val);
`,
  },
  {
    id: "detect-cycle",
    title: "Detect a cycle",
    category: "Linked lists",
    description: "Floyd's tortoise and hare: a fast pointer laps a slow one in a loop.",
    time: "O(n)",
    space: "O(1)",
    shows: ["linked list"],
    code: `// Floyd's cycle detection: if fast ever meets slow, the list loops
function hasCycle(head) {
  let slow = head;
  let fast = head;
  while (fast && fast.next) {
    slow = slow.next;
    fast = fast.next.next;
    if (slow === fast) return true;
  }
  return false;
}

const head = { val: 1, next: null };
let tail = head;
for (const v of [2, 3, 4, 5]) {
  tail.next = { val: v, next: null };
  tail = tail.next;
}
tail.next = head.next.next; // 5 points back to 3

const loops = hasCycle(head);
console.log("has cycle?", loops);
`,
  },

  // ── Trees ───────────────────────────────────────────────────────────────────
  {
    id: "bst-inorder",
    title: "Binary search tree",
    category: "Trees",
    description: "Insert values into a BST, then an in-order walk reads them sorted.",
    time: "O(n log n) avg",
    space: "O(n)",
    shows: ["tree", "array"],
    code: `// Binary search tree: build it, then walk it in order
function insert(root, val) {
  if (root === null) return { val, left: null, right: null };
  if (val < root.val) root.left = insert(root.left, val);
  else root.right = insert(root.right, val);
  return root;
}

function inorder(root, out) {
  if (root === null) return out;
  inorder(root.left, out);
  out.push(root.val);
  inorder(root.right, out);
  return out;
}

let root = null;
for (const v of [8, 3, 10, 1, 6, 14, 4]) {
  root = insert(root, v);
}
const sorted = inorder(root, []);
console.log(sorted);
`,
  },
  {
    id: "tree-depth",
    title: "Maximum depth of a tree",
    category: "Trees",
    description: "Each node's depth is one more than its deeper child's.",
    time: "O(n)",
    space: "O(h)",
    shows: ["tree"],
    code: `// Maximum depth: 1 + the deeper of the two subtrees
function maxDepth(node) {
  if (node === null) return 0;
  const leftDepth = maxDepth(node.left);
  const rightDepth = maxDepth(node.right);
  return 1 + Math.max(leftDepth, rightDepth);
}

const root = {
  val: 1,
  left: { val: 2, left: { val: 4, left: null, right: null }, right: { val: 5, left: null, right: null } },
  right: { val: 3, left: null, right: { val: 6, left: { val: 7, left: null, right: null }, right: null } },
};
const depth = maxDepth(root);
console.log("depth:", depth);
`,
  },

  // ── Graphs ──────────────────────────────────────────────────────────────────
  {
    id: "bfs",
    title: "Breadth-first search",
    category: "Graphs",
    description: "Visit nodes level by level using a queue.",
    time: "O(V + E)",
    space: "O(V)",
    shows: ["graph", "queue", "hash map"],
    code: `// Breadth-first search: a queue visits the graph level by level
const graph = {
  A: ["B", "C"],
  B: ["D", "E"],
  C: ["F"],
  D: [],
  E: ["F"],
  F: [],
};

function bfs(start) {
  const queue = [start];
  const visited = { [start]: true };
  const order = [];
  while (queue.length > 0) {
    const node = queue.shift();
    order.push(node);
    for (const next of graph[node]) {
      if (!visited[next]) {
        visited[next] = true;
        queue.push(next);
      }
    }
  }
  return order;
}

const order = bfs("A");
console.log(order.join(" -> "));
`,
  },
  {
    id: "dfs",
    title: "Depth-first search",
    category: "Graphs",
    description: "Go as deep as possible before backtracking: follow the call stack.",
    time: "O(V + E)",
    space: "O(V)",
    shows: ["graph", "hash map"],
    code: `// Depth-first search: go deep first, backtrack when stuck
const graph = {
  A: ["B", "C"],
  B: ["A", "D", "E"],
  C: ["A", "F"],
  D: ["B"],
  E: ["B", "F"],
  F: ["C", "E"],
};

const visited = {};
const order = [];

function dfs(node) {
  visited[node] = true;
  order.push(node);
  for (const next of graph[node]) {
    if (!visited[next]) dfs(next);
  }
}

dfs("A");
console.log(order.join(" -> "));
`,
  },
  {
    id: "topological-sort",
    title: "Topological sort",
    category: "Graphs",
    description: "Kahn's algorithm: repeatedly take a task with no unmet prerequisites.",
    time: "O(V + E)",
    space: "O(V)",
    shows: ["graph", "queue", "hash map"],
    code: `// Topological sort (Kahn's algorithm): an order where every edge points forward
const graph = {
  shop: ["cook"],
  cook: ["eat"],
  wash: ["cook"],
  eat: ["clean"],
  clean: [],
};

function topoSort() {
  const indegree = {};
  for (const task in graph) indegree[task] = 0;
  for (const task in graph) {
    for (const next of graph[task]) indegree[next]++;
  }

  const queue = [];
  for (const task in indegree) {
    if (indegree[task] === 0) queue.push(task);
  }

  const order = [];
  while (queue.length > 0) {
    const task = queue.shift();
    order.push(task);
    for (const next of graph[task]) {
      indegree[next]--;
      if (indegree[next] === 0) queue.push(next);
    }
  }
  return order;
}

const order = topoSort();
console.log(order.join(" -> "));
`,
  },

  // ── Dynamic programming ─────────────────────────────────────────────────────
  {
    id: "climbing-stairs",
    title: "Climbing stairs",
    category: "Dynamic programming",
    description: "Ways to reach a step = ways to reach the two steps below it.",
    time: "O(n)",
    space: "O(n)",
    shows: ["array", "pointers"],
    code: `// Climbing stairs: take 1 or 2 steps at a time; count the ways to the top
function climbStairs(steps) {
  const dp = new Array(steps + 1).fill(0);
  dp[0] = 1;
  dp[1] = 1;
  for (let i = 2; i <= steps; i++) {
    dp[i] = dp[i - 1] + dp[i - 2];
  }
  return dp[steps];
}

const ways = climbStairs(7);
console.log("ways:", ways);
`,
  },
  {
    id: "kadane",
    title: "Maximum subarray (Kadane)",
    category: "Dynamic programming",
    description: "Extend the running sum or start fresh, keeping the best seen.",
    time: "O(n)",
    space: "O(1)",
    shows: ["array", "pointers"],
    code: `// Kadane's algorithm: extend the running sum, or start again from here
function maxSubarray(nums) {
  let runningSum = nums[0];
  let best = nums[0];
  for (let i = 1; i < nums.length; i++) {
    runningSum = Math.max(nums[i], runningSum + nums[i]);
    best = Math.max(best, runningSum);
  }
  return best;
}

const nums = [-2, 1, -3, 4, -1, 2, 1, -5, 4];
const best = maxSubarray(nums);
console.log("largest sum:", best);
`,
  },
  {
    id: "coin-change",
    title: "Coin change",
    category: "Dynamic programming",
    description: "Fewest coins for every amount, built up from smaller amounts.",
    time: "O(amount × coins)",
    space: "O(amount)",
    shows: ["array", "pointers"],
    code: `// Coin change: fewest coins for each amount, from 0 up to the target
function coinChange(coins, amount) {
  const dp = new Array(amount + 1).fill(Infinity);
  dp[0] = 0;
  for (let i = 1; i <= amount; i++) {
    for (const coin of coins) {
      if (coin <= i && dp[i - coin] + 1 < dp[i]) {
        dp[i] = dp[i - coin] + 1;
      }
    }
  }
  return dp[amount] === Infinity ? -1 : dp[amount];
}

const coins = [1, 3, 4];
const fewest = coinChange(coins, 6);
console.log("fewest coins:", fewest);
`,
  },
];

export function examplesIn(category: ExampleCategory): Example[] {
  return EXAMPLES.filter((e) => e.category === category);
}

/** Case-insensitive match on title, description, category and visuals. */
export function searchExamples(query: string): Example[] {
  const q = query.trim().toLowerCase();
  if (!q) return EXAMPLES;
  return EXAMPLES.filter((e) =>
    [e.title, e.description, e.category, ...e.shows].some((s) =>
      s.toLowerCase().includes(q),
    ),
  );
}
