#!/usr/bin/env python3
"""Build and execute-verify public/data/cs_terminle.json (36 IBDP CS 2027 Python puzzles)."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "public" / "data" / "cs_terminle.json"

EXC_LINE_RE = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*(?:Error|Exception))\b")


def build_puzzles() -> list[dict[str, Any]]:
    return [
        # --- B2.1 Variables, types, strings, slicing (5) ---
        {
            "id": "cs-b21-01",
            "title": "Negative Step Slice",
            "topicCode": "B2.1",
            "topicName": "Variables, Types & String Slicing",
            "level": "SL",
            "difficulty": "core",
            "code": 's = "ALGORITHM"\nprint(s[1:7:2])',
            "expectedOutput": "LOI",
            "expectedKind": "stdout",
            "hints": [
                "Python slicing s[start:stop:step] stops before index 7.",
                "Indices 1, 3, 5 in 'ALGORITHM' are selected.",
            ],
            "explanation": "In 'ALGORITHM', index 1='L', 3='O', 5='I'. Index 7 ('H') is excluded because stop is exclusive.",
        },
        {
            "id": "cs-b21-02",
            "title": "Floor Division vs Modulo",
            "topicCode": "B2.1",
            "topicName": "Variables, Types & String Slicing",
            "level": "SL",
            "difficulty": "core",
            "code": "a, b = -17, 5\nprint(f\"{a // b}:{a % b}\")",
            "expectedOutput": "-4:3",
            "expectedKind": "stdout",
            "hints": [
                "Python's // rounds toward negative infinity, not toward zero.",
                "a == (a // b) * b + (a % b) always holds.",
            ],
            "explanation": "-17 // 5 floors -3.4 to -4. Then -17 - (-4 * 5) = 3, matching Python's divisor-sign modulo rule.",
        },
        {
            "id": "cs-b21-03",
            "title": "List Aliasing Trap",
            "topicCode": "B2.1",
            "topicName": "Variables, Types & String Slicing",
            "level": "SL",
            "difficulty": "hard",
            "code": "a = [1, 2, 3]\nb = a\nb[1] = 9\nprint(sum(a) + len(b))",
            "expectedOutput": "16",
            "expectedKind": "stdout",
            "hints": [
                "b = a copies the reference, not the list.",
                "Mutating b[1] also changes a[1].",
            ],
            "explanation": "a and b reference the same list [1, 9, 3], so sum(a)=13 and len(b)=3, giving 16.",
        },
        {
            "id": "cs-b21-04",
            "title": "Reverse Palindrome Slice",
            "topicCode": "B2.1",
            "topicName": "Variables, Types & String Slicing",
            "level": "SL",
            "difficulty": "core",
            "code": 'word = "Python3"\nprint(word[-2::-2])',
            "expectedOutput": "nhy",
            "expectedKind": "stdout",
            "hints": [
                "Index -2 is the second-to-last character ('n').",
                "Step -2 moves left by 2 each time.",
            ],
            "explanation": "Starting at index 5 ('n'), stepping -2 visits index 5 ('n'), index 3 ('h'), index 1 ('y').",
        },
        {
            "id": "cs-b21-05",
            "title": "Input Split & Cast",
            "topicCode": "B2.1",
            "topicName": "Variables, Types & String Slicing",
            "level": "SL",
            "difficulty": "core",
            "code": "vals = list(map(int, input().split(',')))\nprint(vals[-1] - vals[0])",
            "stdin": "4, 11, 19\n",
            "expectedOutput": "15",
            "expectedKind": "stdout",
            "hints": [
                "input().split(',') splits the stdin line on commas.",
                "int() strips surrounding whitespace automatically.",
            ],
            "explanation": "vals becomes [4, 11, 19]. vals[-1] - vals[0] = 19 - 4 = 15.",
        },
        # --- B2.2 Loops, conditionals, nested iteration, comprehensions (5) ---
        {
            "id": "cs-b22-01",
            "title": "Filtered List Comprehension",
            "topicCode": "B2.2",
            "topicName": "Control Flow & Comprehensions",
            "level": "SL",
            "difficulty": "core",
            "code": "nums = [x * 2 for x in range(1, 6) if x % 2 == 1]\nprint(nums)",
            "expectedOutput": "[2, 6, 10]",
            "expectedKind": "stdout",
            "hints": [
                "range(1, 6) yields 1, 2, 3, 4, 5.",
                "Only odd values pass x % 2 == 1.",
            ],
            "explanation": "Odd x values are 1, 3, 5; multiplying each by 2 yields [2, 6, 10].",
        },
        {
            "id": "cs-b22-02",
            "title": "Loop Else Clause",
            "topicCode": "B2.2",
            "topicName": "Control Flow & Comprehensions",
            "level": "SL",
            "difficulty": "hard",
            "code": (
                "out = 0\n"
                "for n in [3, 5, 7]:\n"
                "    if n % 2 == 0:\n"
                "        break\n"
                "    out += n\n"
                "else:\n"
                "    out += 10\n"
                "print(out)"
            ),
            "expectedOutput": "25",
            "expectedKind": "stdout",
            "hints": [
                "A for-else block runs only if the loop completes without break.",
                "None of 3, 5, 7 is even.",
            ],
            "explanation": "The loop sums 3+5+7=15 without breaking, so the else branch runs and adds 10 -> 25.",
        },
        {
            "id": "cs-b22-03",
            "title": "Nested Diagonal Accumulator",
            "topicCode": "B2.2",
            "topicName": "Control Flow & Comprehensions",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "total = 0\n"
                "for i in range(3):\n"
                "    for j in range(i + 1):\n"
                "        total += i + j\n"
                "print(total)"
            ),
            "expectedOutput": "12",
            "expectedKind": "stdout",
            "hints": [
                "Trace pairs (i, j) with 0 <= j <= i < 3.",
                "i=0: (0,0); i=1: (1,0),(1,1); i=2: (2,0),(2,1),(2,2).",
            ],
            "explanation": "Pair sums: 0 + (1+2) + (2+3+4) = 12.",
        },
        {
            "id": "cs-b22-04",
            "title": "Short-Circuit Truthiness",
            "topicCode": "B2.2",
            "topicName": "Control Flow & Comprehensions",
            "level": "SL",
            "difficulty": "hard",
            "code": "items = [0, '', [], 'IB', 99]\nprint(next(x for x in items if x))",
            "expectedOutput": "IB",
            "expectedKind": "stdout",
            "hints": [
                "0, '', and [] are all falsy in Python.",
                "next() returns the first truthy element.",
            ],
            "explanation": "0, empty string, and empty list evaluate to False; 'IB' is the first truthy value.",
        },
        {
            "id": "cs-b22-05",
            "title": "While Sentinel Trace",
            "topicCode": "B2.2",
            "topicName": "Control Flow & Comprehensions",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "x, c = 20, 0\n"
                "while x > 1:\n"
                "    x = x // 2 if x % 2 == 0 else x - 1\n"
                "    c += 1\n"
                "print(c)"
            ),
            "expectedOutput": "5",
            "expectedKind": "stdout",
            "hints": [
                "Trace x step by step: 20 -> 10 -> 5 -> ...",
                "Count iterations until x reaches 1.",
            ],
            "explanation": "x steps: 20->10 (1), 10->5 (2), 5->4 (3), 4->2 (4), 2->1 (5). Loop ends after 5 steps.",
        },
        # --- B2.3 Functions, scope, default/mutable args, recursion (5) ---
        {
            "id": "cs-b23-01",
            "title": "Mutable Default Argument",
            "topicCode": "B2.3",
            "topicName": "Functions, Scope & Recursion",
            "level": "SL",
            "difficulty": "hard",
            "code": (
                "def push(val, buf=[]):\n"
                "    buf.append(val)\n"
                "    return buf\n"
                "push(1)\n"
                "print(push(2))"
            ),
            "expectedOutput": "[1, 2]",
            "expectedKind": "stdout",
            "hints": [
                "Default argument [] is evaluated once when def executes.",
                "Subsequent calls without buf reuse the same list.",
            ],
            "explanation": "Python binds buf=[] once at function definition, so push(1) leaves [1] and push(2) yields [1, 2].",
        },
        {
            "id": "cs-b23-02",
            "title": "UnboundLocal Scope Error",
            "topicCode": "B2.3",
            "topicName": "Functions, Scope & Recursion",
            "level": "SL",
            "difficulty": "enrichment",
            "code": (
                "count = 5\n"
                "def bump():\n"
                "    count += 1\n"
                "    return count\n"
                "print(bump())"
            ),
            "expectedOutput": "UnboundLocalError",
            "expectedKind": "error",
            "hints": [
                "Assigning count += 1 inside bump() makes count a local variable.",
                "Reading count before local assignment raises an exception.",
            ],
            "explanation": "Without `global count`, Python treats `count` as local because of `+=`, causing UnboundLocalError.",
        },
        {
            "id": "cs-b23-03",
            "title": "Recursive Mystery Sum",
            "topicCode": "B2.3",
            "topicName": "Functions, Scope & Recursion",
            "level": "HL",
            "difficulty": "core",
            "code": (
                "def f(n):\n"
                "    if n <= 1:\n"
                "        return n\n"
                "    return n + f(n - 2)\n"
                "print(f(7))"
            ),
            "expectedOutput": "16",
            "expectedKind": "stdout",
            "hints": [
                "Unwind the call stack: f(7) = 7 + f(5).",
                "Base case triggers at f(1) = 1.",
            ],
            "explanation": "f(7) = 7 + 5 + 3 + 1 = 16.",
        },
        {
            "id": "cs-b23-04",
            "title": "Recursive Digit Fold",
            "topicCode": "B2.3",
            "topicName": "Functions, Scope & Recursion",
            "level": "HL",
            "difficulty": "hard",
            "code": (
                "def dsum(n):\n"
                "    return n if n < 10 else dsum(n // 10 + n % 10)\n"
                "print(dsum(987))"
            ),
            "expectedOutput": "6",
            "expectedKind": "stdout",
            "hints": [
                "Each recursive call replaces n with (n // 10) + (n % 10).",
                "987 -> 98 + 7 = 105 -> ...",
            ],
            "explanation": "987 -> 98+7=105 -> 10+5=15 -> 1+5=6 (< 10, returns 6).",
        },
        {
            "id": "cs-b23-05",
            "title": "Closure Late Binding",
            "topicCode": "B2.3",
            "topicName": "Functions, Scope & Recursion",
            "level": "HL",
            "difficulty": "enrichment",
            "code": (
                "fns = [lambda x: x + i for i in range(3)]\n"
                "print([f(10) for f in fns])"
            ),
            "expectedOutput": "[12, 12, 12]",
            "expectedKind": "stdout",
            "hints": [
                "Lambdas capture the variable i by reference, not its loop value.",
                "After the loop finishes, i equals 2.",
            ],
            "explanation": "All three lambdas look up i after the loop ends (i=2), so each returns 10 + 2 = 12.",
        },
        # --- B2.4 Search & sort traces (5) ---
        {
            "id": "cs-b24-01",
            "title": "Binary Search Probe Count",
            "topicCode": "B2.4",
            "topicName": "Searching & Sorting Algorithms",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "arr = [4, 8, 15, 16, 23, 42]\n"
                "lo, hi, probes = 0, len(arr) - 1, []\n"
                "while lo <= hi:\n"
                "    mid = (lo + hi) // 2\n"
                "    probes.append(arr[mid])\n"
                "    if arr[mid] == 23: break\n"
                "    elif arr[mid] < 23: lo = mid + 1\n"
                "    else: hi = mid - 1\n"
                "print(probes)"
            ),
            "expectedOutput": "[15, 23]",
            "expectedKind": "stdout",
            "hints": [
                "Initial lo=0, hi=5 -> mid=2 -> arr[2]=15.",
                "Since 15 < 23, lo becomes 3, mid=(3+5)//2=4.",
            ],
            "explanation": "First probe mid=2 gives 15; second probe mid=4 gives 23 and breaks.",
        },
        {
            "id": "cs-b24-02",
            "title": "Bubble Sort One Pass",
            "topicCode": "B2.4",
            "topicName": "Searching & Sorting Algorithms",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "a = [5, 1, 4, 2, 8]\n"
                "swaps = 0\n"
                "for j in range(len(a) - 1):\n"
                "    if a[j] > a[j + 1]:\n"
                "        a[j], a[j + 1] = a[j + 1], a[j]\n"
                "        swaps += 1\n"
                "print(f\"{a}|{swaps}\")"
            ),
            "expectedOutput": "[1, 4, 2, 5, 8]|3",
            "expectedKind": "stdout",
            "hints": [
                "Adjacent comparisons: (5,1) swap, (5,4) swap, (5,2) swap, (5,8) keep.",
                "Format is list|swaps.",
            ],
            "explanation": "5 bubbles past 1, 4, and 2 (3 swaps) and stops before 8, leaving [1, 4, 2, 5, 8]|3.",
        },
        {
            "id": "cs-b24-03",
            "title": "Insertion Sort Pass Two",
            "topicCode": "B2.4",
            "topicName": "Searching & Sorting Algorithms",
            "level": "SL",
            "difficulty": "hard",
            "code": (
                "a = [7, 3, 5, 2]\n"
                "for i in range(1, 3):\n"
                "    key, j = a[i], i - 1\n"
                "    while j >= 0 and a[j] > key:\n"
                "        a[j + 1] = a[j]\n"
                "        j -= 1\n"
                "    a[j + 1] = key\n"
                "print(a)"
            ),
            "expectedOutput": "[3, 5, 7, 2]",
            "expectedKind": "stdout",
            "hints": [
                "The loop runs only for i = 1 and i = 2; index 3 (value 2) is untouched.",
                "Prefix [7, 3, 5] becomes sorted.",
            ],
            "explanation": "After i=1: [3, 7, 5, 2]. After i=2: [3, 5, 7, 2]. Value 2 at index 3 has not been inserted yet.",
        },
        {
            "id": "cs-b24-04",
            "title": "Selection Sort Swap Trace",
            "topicCode": "B2.4",
            "topicName": "Searching & Sorting Algorithms",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "a = [9, 4, 6, 2, 5]\n"
                "for i in range(2):\n"
                "    m = min(range(i, len(a)), key=a.__getitem__)\n"
                "    a[i], a[m] = a[m], a[i]\n"
                "print(a)"
            ),
            "expectedOutput": "[2, 4, 6, 9, 5]",
            "expectedKind": "stdout",
            "hints": [
                "i=0 finds global min (2 at idx 3) and swaps with a[0]=9.",
                "i=1 finds min of [4, 6, 9, 5], which is already at idx 1.",
            ],
            "explanation": "Pass i=0 swaps 9 and 2 -> [2, 4, 6, 9, 5]. Pass i=1 keeps 4 in place.",
        },
        {
            "id": "cs-b24-05",
            "title": "Linear Search Early Return",
            "topicCode": "B2.4",
            "topicName": "Searching & Sorting Algorithms",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "def search(xs, target):\n"
                "    for idx, val in enumerate(xs):\n"
                "        if val == target:\n"
                "            return idx\n"
                "    return -1\n"
                "print(search([8, 3, 8, 5], 8) + search([8, 3], 9))"
            ),
            "expectedOutput": "-1",
            "expectedKind": "stdout",
            "hints": [
                "Linear search returns the first matching index.",
                "Missing targets return -1.",
            ],
            "explanation": "First 8 is at index 0; 9 is not found (-1). 0 + (-1) = -1.",
        },
        # --- B2.5 File / Exception handling (4) ---
        {
            "id": "cs-b25-01",
            "title": "Try-Except-Finally Order",
            "topicCode": "B2.5",
            "topicName": "Exception Handling & Robustness",
            "level": "SL",
            "difficulty": "hard",
            "code": (
                "log = []\n"
                "try:\n"
                "    log.append(int('12x'))\n"
                "except ValueError:\n"
                "    log.append('V')\n"
                "finally:\n"
                "    log.append('F')\n"
                "print(''.join(log))"
            ),
            "expectedOutput": "VF",
            "expectedKind": "stdout",
            "hints": [
                "int('12x') fails before append runs.",
                "finally always runs after except.",
            ],
            "explanation": "int('12x') raises ValueError -> except appends 'V' -> finally appends 'F' -> 'VF'.",
        },
        {
            "id": "cs-b25-02",
            "title": "Dictionary Lookup Trap",
            "topicCode": "B2.5",
            "topicName": "Exception Handling & Robustness",
            "level": "SL",
            "difficulty": "core",
            "code": "scores = {'Ada': 95, 'Alan': 98}\nprint(scores['Grace'])",
            "expectedOutput": "KeyError",
            "expectedKind": "error",
            "hints": [
                "Using [] instead of .get() on a missing dict key fails.",
                "Name the exact Python exception class.",
            ],
            "explanation": "Subscripting a missing key in a Python dict raises KeyError.",
        },
        {
            "id": "cs-b25-03",
            "title": "Uncaught Index Bounds",
            "topicCode": "B2.5",
            "topicName": "Exception Handling & Robustness",
            "level": "SL",
            "difficulty": "core",
            "code": "data = [10, 20, 30]\nprint(data[len(data)])",
            "expectedOutput": "IndexError",
            "expectedKind": "error",
            "hints": [
                "Valid positive indices for length 3 are 0, 1, 2.",
                "Accessing index 3 triggers a bounds exception.",
            ],
            "explanation": "len(data) is 3, which is out of range for a 3-element list, raising IndexError.",
        },
        {
            "id": "cs-b25-04",
            "title": "Zero Division Guard",
            "topicCode": "B2.5",
            "topicName": "Exception Handling & Robustness",
            "level": "SL",
            "difficulty": "core",
            "code": "n = int(input())\nprint(100 // (n - 5))",
            "stdin": "5\n",
            "expectedOutput": "ZeroDivisionError",
            "expectedKind": "error",
            "hints": [
                "stdin provides n = 5.",
                "Denominator n - 5 evaluates to 0.",
            ],
            "explanation": "With n = 5, 100 // 0 raises ZeroDivisionError.",
        },
        # --- B3.1-B3.2 OOP (4) ---
        {
            "id": "cs-b31-01",
            "title": "Class vs Instance Attribute",
            "topicCode": "B3.1",
            "topicName": "Object-Oriented Programming",
            "level": "SL",
            "difficulty": "hard",
            "code": (
                "class Node:\n"
                "    count = 0\n"
                "    def __init__(self):\n"
                "        Node.count += 1\n"
                "a, b = Node(), Node()\n"
                "a.count = 99\n"
                "print(f\"{a.count}:{b.count}\")"
            ),
            "expectedOutput": "99:2",
            "expectedKind": "stdout",
            "hints": [
                "Two Node() calls increment Node.count to 2.",
                "a.count = 99 shadows the class attribute only on instance a.",
            ],
            "explanation": "Node.count is 2. Assigning a.count = 99 creates an instance attribute on a, while b.count still reads Node.count (2).",
        },
        {
            "id": "cs-b32-01",
            "title": "Inheritance & Method Override",
            "topicCode": "B3.2",
            "topicName": "Inheritance & Polymorphism",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "class Base:\n"
                "    def calc(self, x): return x + 1\n"
                "class Sub(Base):\n"
                "    def calc(self, x): return super().calc(x) * 2\n"
                "print(Sub().calc(4))"
            ),
            "expectedOutput": "10",
            "expectedKind": "stdout",
            "hints": [
                "super().calc(4) calls Base.calc(4).",
                "Then Sub doubles that result.",
            ],
            "explanation": "Base.calc(4) returns 5; Sub.calc multiplies by 2 to return 10.",
        },
        {
            "id": "cs-b32-02",
            "title": "Encapsulation Name Mangling",
            "topicCode": "B3.1",
            "topicName": "Object-Oriented Programming",
            "level": "SL",
            "difficulty": "enrichment",
            "code": (
                "class Vault:\n"
                "    def __init__(self, pin):\n"
                "        self.__pin = pin\n"
                "    def check(self, guess):\n"
                "        return guess == self.__pin\n"
                "v = Vault(42)\n"
                "print(v.check(42), hasattr(v, '__pin'))"
            ),
            "expectedOutput": "True False",
            "expectedKind": "stdout",
            "hints": [
                "Double underscore __pin is name-mangled to _Vault__pin.",
                "Inside check(), Python resolves self.__pin automatically.",
            ],
            "explanation": "v.check(42) is True, while external hasattr(v, '__pin') is False because Python mangles __pin to _Vault__pin.",
        },
        {
            "id": "cs-b32-03",
            "title": "Polymorphic Dispatch",
            "topicCode": "B3.2",
            "topicName": "Inheritance & Polymorphism",
            "level": "SL",
            "difficulty": "core",
            "code": (
                "class Shape:\n"
                "    def area(self): return 0\n"
                "class Square(Shape):\n"
                "    def __init__(self, s): self.s = s\n"
                "    def area(self): return self.s * self.s\n"
                "print(sum(x.area() for x in [Shape(), Square(3), Square(4)]))"
            ),
            "expectedOutput": "25",
            "expectedKind": "stdout",
            "hints": [
                "Each object dispatches its own area() method.",
                "0 + 9 + 16.",
            ],
            "explanation": "Polymorphism calls Shape.area() -> 0, Square(3).area() -> 9, Square(4).area() -> 16; sum is 25.",
        },
        # --- B4.1 HL ADTs (4) ---
        {
            "id": "cs-b41-01",
            "title": "Stack LIFO Trace",
            "topicCode": "B4.1",
            "topicName": "Abstract Data Types (HL)",
            "level": "HL",
            "difficulty": "core",
            "code": (
                "stk = []\n"
                "for ch in 'AB*C*D':\n"
                "    if ch == '*': stk.pop()\n"
                "    else: stk.append(ch)\n"
                "print(''.join(stk))"
            ),
            "expectedOutput": "AD",
            "expectedKind": "stdout",
            "hints": [
                "Letters push onto the stack; '*' pops the top.",
                "Trace: A -> AB -> A -> AC -> A -> AD.",
            ],
            "explanation": "Push A, B; pop B; push C; pop C; push D -> stack holds ['A', 'D'] -> 'AD'.",
        },
        {
            "id": "cs-b41-02",
            "title": "Queue FIFO Dequeue",
            "topicCode": "B4.1",
            "topicName": "Abstract Data Types (HL)",
            "level": "HL",
            "difficulty": "core",
            "code": (
                "from collections import deque\n"
                "q = deque([10, 20, 30])\n"
                "q.append(q.popleft() + 5)\n"
                "q.popleft()\n"
                "print(list(q))"
            ),
            "expectedOutput": "[30, 15]",
            "expectedKind": "stdout",
            "hints": [
                "popleft() removes from the front (FIFO).",
                "10 is dequeued, 15 is enqueued at the back, then 20 is dequeued.",
            ],
            "explanation": "Start [10,20,30] -> pop 10, push 15 -> [20,30,15] -> pop 20 -> [30, 15].",
        },
        {
            "id": "cs-b41-03",
            "title": "Linked List Traversal",
            "topicCode": "B4.1",
            "topicName": "Abstract Data Types (HL)",
            "level": "HL",
            "difficulty": "hard",
            "code": (
                "class Node:\n"
                "    def __init__(self, v, nxt=None): self.v, self.nxt = v, nxt\n"
                "head = Node(2, Node(4, Node(6)))\n"
                "cur, acc = head, 0\n"
                "while cur:\n"
                "    acc = acc * 10 + cur.v\n"
                "    cur = cur.nxt\n"
                "print(acc)"
            ),
            "expectedOutput": "246",
            "expectedKind": "stdout",
            "hints": [
                "The linked list nodes hold 2 -> 4 -> 6.",
                "Each step shifts acc left in base 10 and adds cur.v.",
            ],
            "explanation": "acc updates: 0->2 -> 24 -> 246 as cur traverses 2 -> 4 -> 6 -> None.",
        },
        {
            "id": "cs-b41-04",
            "title": "BST In-Order Traversal",
            "topicCode": "B4.1",
            "topicName": "Abstract Data Types (HL)",
            "level": "HL",
            "difficulty": "hard",
            "code": (
                "def inorder(t):\n"
                "    if not t: return []\n"
                "    return inorder(t[1]) + [t[0]] + inorder(t[2])\n"
                "tree = (5, (2, None, (3, None, None)), (8, None, None))\n"
                "print(inorder(tree))"
            ),
            "expectedOutput": "[2, 3, 5, 8]",
            "expectedKind": "stdout",
            "hints": [
                "Each node tuple is (value, left, right).",
                "In-order traversal visits Left, Root, Right.",
            ],
            "explanation": "In-order traversal of a Binary Search Tree yields keys in sorted ascending order: [2, 3, 5, 8].",
        },
        # --- A1.2 Binary/Hex/Bitwise & Boolean trace (4) ---
        {
            "id": "cs-a12-01",
            "title": "Binary Bitwise Mask",
            "topicCode": "A1.2",
            "topicName": "Binary, Hex & Bitwise Logic",
            "level": "SL",
            "difficulty": "core",
            "code": "x = 0b10110 & 0b01101\nprint(format(x, '05b'))",
            "expectedOutput": "00100",
            "expectedKind": "stdout",
            "hints": [
                "Bitwise & outputs 1 only where both bits are 1.",
                "format(x, '05b') pads to 5 binary digits.",
            ],
            "explanation": "10110 & 01101 = 00100 (only bit 2 is 1 in both).",
        },
        {
            "id": "cs-a12-02",
            "title": "Left & Right Bit Shifts",
            "topicCode": "A1.2",
            "topicName": "Binary, Hex & Bitwise Logic",
            "level": "SL",
            "difficulty": "core",
            "code": "print((5 << 2) | (12 >> 2))",
            "expectedOutput": "23",
            "expectedKind": "stdout",
            "hints": [
                "5 << 2 multiplies 5 by 2^2 = 20 (10100 in binary).",
                "12 >> 2 divides 12 by 4 = 3 (00011 in binary).",
            ],
            "explanation": "20 (10100) | 3 (00011) = 23 (10111).",
        },
        {
            "id": "cs-a12-03",
            "title": "XOR Swap In-Place",
            "topicCode": "A1.2",
            "topicName": "Binary, Hex & Bitwise Logic",
            "level": "SL",
            "difficulty": "hard",
            "code": "a, b = 0x1A, 0x0F\na ^= b; b ^= a; a ^= b\nprint(f\"{a}:{b}\")",
            "expectedOutput": "15:26",
            "expectedKind": "stdout",
            "hints": [
                "0x1A = 26 and 0x0F = 15 in decimal.",
                "Three XOR steps swap a and b without a temp variable.",
            ],
            "explanation": "0x1A is 26 and 0x0F is 15. After the XOR swap, a=15 and b=26 -> '15:26'.",
        },
        {
            "id": "cs-a12-04",
            "title": "De Morgan Boolean Trace",
            "topicCode": "A1.2",
            "topicName": "Binary, Hex & Bitwise Logic",
            "level": "SL",
            "difficulty": "core",
            "code": "p, q = True, False\nprint((not (p and q)) == ((not p) or (not q)))",
            "expectedOutput": "True",
            "expectedKind": "stdout",
            "hints": [
                "Apply De Morgan's Law: NOT (P AND Q) <-> (NOT P) OR (NOT Q).",
                "Both sides evaluate to the same boolean.",
            ],
            "explanation": "not(True and False) is True, and (False or True) is True; equality returns True.",
        },
    ]


def verify_puzzle(puzzle: dict[str, Any]) -> None:
    """Run puzzle code in a subprocess and assert stdout or exception matches expectedOutput."""
    proc = subprocess.run(
        [sys.executable, "-c", puzzle["code"]],
        input=puzzle.get("stdin"),
        text=True,
        capture_output=True,
        timeout=5,
    )
    pid = puzzle["id"]
    expected_kind = puzzle["expectedKind"]
    expected_output = puzzle["expectedOutput"]

    if len(expected_output) == 0 or len(expected_output) > 24 or "\n" in expected_output:
        raise AssertionError(f"{pid}: expectedOutput must be single-line 1..24 chars, got {expected_output!r}")

    if expected_kind == "stdout":
        if proc.returncode != 0:
            raise AssertionError(f"{pid}: expected stdout {expected_output!r}, got rc={proc.returncode} stderr={proc.stderr!r}")
        actual = proc.stdout.rstrip("\r\n")
        if actual != expected_output:
            raise AssertionError(f"{pid}: stdout mismatch: expected {expected_output!r}, got {actual!r}")
    elif expected_kind == "error":
        if proc.returncode == 0:
            raise AssertionError(f"{pid}: expected error {expected_output!r}, but exited 0 with stdout={proc.stdout!r}")
        lines = [ln.strip() for ln in proc.stderr.splitlines() if ln.strip()]
        if not lines:
            raise AssertionError(f"{pid}: expected error {expected_output!r}, got empty stderr")
        match = EXC_LINE_RE.match(lines[-1])
        actual_exc = match.group(1) if match else lines[-1]
        if actual_exc != expected_output:
            raise AssertionError(f"{pid}: error mismatch: expected {expected_output!r}, got {actual_exc!r} (line={lines[-1]!r})")
    else:
        raise AssertionError(f"{pid}: invalid expectedKind={expected_kind!r}")


def main() -> None:
    puzzles = build_puzzles()
    if len(puzzles) != 36:
        raise AssertionError(f"Expected 36 puzzles, got {len(puzzles)}")

    seen_ids: set[str] = set()
    for p in puzzles:
        if p["id"] in seen_ids:
            raise AssertionError(f"Duplicate puzzle id: {p['id']}")
        seen_ids.add(p["id"])
        verify_puzzle(p)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(puzzles, ensure_ascii=False, indent=2).encode("utf-8")
    OUT_PATH.write_bytes(encoded)

    topics: dict[str, int] = {}
    for p in puzzles:
        topics[p["topicCode"]] = topics.get(p["topicCode"], 0) + 1
    topic_summary = ", ".join(f"{k}:{v}" for k, v in sorted(topics.items()))
    print(f"[build_cs_terminle] verified={len(puzzles)} bytes={len(encoded):,} topics=({topic_summary})")


if __name__ == "__main__":
    main()
