export const basicTestContent = `### You are calling mock endpoint for streaming mock data.

- To mock a failed response, write: **fail**
- To mock a mid-sentence failed response, write: **midway fail**
- To mock a incomplete response, write: **incomplete fail**
- To mock a file search, write: **rag** -- _make sure to have a RAG index selected_
- To mock a code block, write: **code block**
- To mock a math block, write: **math block**
- To mock a subagent, write: **subagent** (optionally followed by its task)
- To mock a quiz, write: **quiz** (or **quiz multi** for a multi-select quiz)
- To mock reading My files, attach a folder and write: **files** followed by the folder name
- To mock reading a page of a PDF in My files, write: **pdfpage** followed by the page (or range) and the path, e.g. pdfpage 2 Course notes/book.pdf
- To mock delegating a PDF in My files to the PDF reader subagent, write: **pdfread** followed by the path (or **pdfread many** and the path, to reach the per-answer limit)
- To mock writing a file into Outputs, write: **writeout** followed by the file name
- To mock writing a note into Agent notes, write: **note** followed by the text of the note
OVER
`

/** `files <folder>`: the mock model lists the folder with `ls` and reads its first file with `read_file`. */
export const MOCK_FILES_PREFIX = 'files'

/** `pdfpage <pages> <path>`: the mock model reads those pages of the PDF with `read_file`. */
export const MOCK_PDF_PAGE_PREFIX = 'pdfpage '

/** The `read_file` input of a `pdfpage` message, e.g. `pdfpage 3-5 Course notes/book.pdf`. */
export const parseMockPdfPage = (message: string): { path: string; pages: string } | null => {
  const match = /^(\S+)\s+(.+)$/.exec(message.slice(MOCK_PDF_PAGE_PREFIX.length).trim())
  return match ? { pages: match[1], path: match[2] } : null
}

/**
 * `pdfread <path>`: the mock model delegates the PDF to the `read_pdf` subagent (on for admins' socket runs with
 * attached folders), whose mock reads pages 1-2 with `read_file` and answers with an excerpt. `pdfread many <path>`
 * calls `read_pdf` again after each answer, one call more than the per-run limit allows.
 */
export const MOCK_PDF_READ_PREFIX = 'pdfread '
export const MOCK_PDF_READ_MANY = 'many '

/** The task the mock model gives `read_pdf`, and the pages its subagent reads. */
export const mockPdfReadTask = 'Summarise the first pages'
export const MOCK_PDF_READ_PAGES = '1-2'

/** Token usage the mock PDF reader reports for each model call (not charged to the user). */
export const mockPdfReaderUsage = { input_tokens: 30, output_tokens: 10, total_tokens: 40 }

/** The `read_pdf` path and how many calls the mock model makes for a `pdfread` message. */
export const parseMockPdfRead = (message: string): { path: string; calls: number } | null => {
  const rest = message.slice(MOCK_PDF_READ_PREFIX.length).trim()
  const many = rest.startsWith(MOCK_PDF_READ_MANY)
  const path = (many ? rest.slice(MOCK_PDF_READ_MANY.length) : rest).trim()
  return path ? { path, calls: many ? 4 : 1 } : null
}

/** The mock PDF reader's answer from what `read_file` returned. */
export const mockPdfReaderAnswer = (content: string) => {
  const flat = content.replace(/\s+/g, ' ').trim()
  return `The PDF says (pages ${MOCK_PDF_READ_PAGES}): "${flat.length > 300 ? `${flat.slice(0, 300)}…` : flat}"`
}

/** `writeout <name>`: the mock model writes `Outputs/<name>` with `write_file`. */
export const MOCK_WRITE_OUTPUT_PREFIX = 'writeout '

/** `note <text>`: the mock model writes `<text>` into `MOCK_NOTE_PATH` with `write_file`. */
export const MOCK_NOTE_PREFIX = 'note '
export const MOCK_NOTE_PATH = 'Agent notes/learner-profile.md'

export const mockOutputContent = (name: string) => `# ${name}\n\nA file written by the mock model.\n`

/** The first file in an `ls` result, whose file lines are `<path> (<n> bytes)` (see `client/util/myFiles/agentTools.ts`). */
export const firstFileInListing = (listing: string): string | null => {
  for (const line of listing.split('\n')) {
    const match = /^(.+) \(\d+ bytes\)$/.exec(line)
    if (match) return match[1]
  }
  return null
}

export const mathTestContent = `
## Math rendering test

### Inline Math to be displayed (as display math)

Let \\(f(x) = x^2\\) and \\(g(x) = 2x + 1\\). Then \\(f(x) + g(x) = x^2 + 2x + 1\\).
The definite integral is \\(\\int_a^b f(x) dx\\).

---

### Display Math Examples

Here is a famous equation: \\[E = mc^2\\]
And another: \\[a^2 + b^2 = c^2\\]
A more complex one: \\[\\sum_{k=1}^N k = \\frac{N(N+1)}{2}\\]

---

### Aligned Equations

Consider the following steps:
\\[\\begin{align*}
  y &= (x+1)^2 \\\\
    &= x^2 + 2x + 1 \\\\
    &= x(x+2) + 1
\\end{align*}\\]

And for some general variables:
\\[\\begin{aligned}
  A &= B + C \\\\
    &= D - E + F
\\end{aligned}\\]

---

### Matrix Examples

A simple 2x2 matrix:
\\[\\begin{bmatrix}
  1 & 0 \\
  0 & 1
\\end{bmatrix}\\]

A determinant:
\\[\\begin{vmatrix}
  a & b \\
  c & d
\\end{vmatrix}\\]

A general matrix with fractions:
\\[\\begin{pmatrix}
  \\frac{1}{3} & \\sqrt{3} \\\\
  \\sin(\\theta) & \\cos(\\phi)
\\end{pmatrix}\\]

---

### Text with Parentheses in Math

Here's a statement with text and math:
\\[
  \\text{The final answer, after several calculations, was approximately } 42 \\text{, which means that } \\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6} \\text{ is always true.}
\\]

This illustrates how a long sentence can contain math:
\\[
  \\text{If we consider the function } f(x) = e^x \\text{, its derivative is simply } \\deriv{f(x)}{x} = e^x \\text{.}
\\]

---

### Code Block Protection Check

\`\`\`python
# This is a Python code block
result = 2 * (3 + 4) # Should not be affected by math preprocessing
# For example, \\(x^2 + y^2\\) here is just a string.
\`\`\`

---

### Mixed Content Test

A quick calculation: \\(2 + 2 = 4\\).

Then we have this:
\\[\\frac{d}{dx} e^x = e^x\\]

Now for an alignment:
\\[\\begin{align*}
  P(A|B) &= \\frac{P(B|A)P(A)}{P(B)} \\\\
         &= \\frac{P(B|A)P(A)}{\\sum P(B|A_i)P(A_i)}
\\end{align*}\\]

And finally, a small matrix:
\\[\\begin{pmatrix}
  5 & 6 \\\\
  7 & 8
\\end{pmatrix}\\]

---

### Additional Macro Tests

The norm of vector \\(\\vec{x}\\) is \\(\\norm{x}\\). Real numbers are in \\(\\R\\), and integers in \\(\\Z\\).
The partial derivative \\(\\pdv{f}{y}\\) is defined. A matrix transpose is denoted by \\(M\\T\\).
We consider the set \\(\\set{x \\mid x \\in \\N}\\).

A vector quantity is denoted as \\(\\vb{v}\\), and its differential as \\(\\dd{t}\\).
The gradient of a scalar field \\(\\phi\\) is \\(\\grad \\phi\\).
The inner product of quantum states \\(\\psi\\) and \\(\\phi\\) is \\(\\braket{\\psi}{\\phi}\\).

---

### Additional MChem Tests

A simple chemical reaction: \\(\\ch{H2 + Cl2 -> 2HCl}\\).
An ion with charge: \\(\\ch{Fe^3+}\\) and an isotope \\(\\ch{^238U}\\).

`

export const mathTestContent2 = `
---

**1. Vector Addition**

\\[
\\mathbf{a} + \\mathbf{b} = 
\\begin{pmatrix}
a_1 \\\\ a_2 \\\\ a_3
\\end{pmatrix}
+
\\begin{pmatrix}
b_1 \\\\ b_2 \\\\ b_3
\\end{pmatrix}
=
\\begin{pmatrix}
a_1 + b_1 \\\\ a_2 + b_2 \\\\ a_3 + b_3
\\end{pmatrix}
\\]

---

**2. Matrix Multiplication**

\\[
AB = 
\\begin{pmatrix}
1 & 2 \\\\
3 & 4
\\end{pmatrix}
\\begin{pmatrix}
5 & 6 \\\\
7 & 8
\\end{pmatrix}
=
\\begin{pmatrix}
1 \\times 5 + 2 \\times 7 & 1 \\times 6 + 2 \\times 8 \\\\
3 \\times 5 + 4 \\times 7 & 3 \\times 6 + 4 \\times 8
\\end{pmatrix}
=
\\begin{pmatrix}
19 & 22 \\\\
43 & 50
\\end{pmatrix}
\\]

---

**3. Solving a System of Linear Equations**

\\[
\\begin{cases}
2x + 3y = 5 \\\\
4x - y = 11
\\end{cases}
\\]

---

**4. Eigenvalue Equation**

\\[
A\\mathbf{v} = \\lambda \\mathbf{v}
\\]

where \\( A \\) is a matrix, \\( \\mathbf{v} \\) is an eigenvector, and \\( \\lambda \\) is an eigenvalue.

---

**5. Determinant of a 2x2 Matrix**

\\[
\\det
\\begin{pmatrix}
a & b \\\\
c & d
\\end{pmatrix}
= ad - bc
\\]

---`

export const codeTestContent = `
## Code block test

### ✅ JavaScript

\`\`\`js
// Basic function
function greet(name) {
  return \`Hello, \${name}!\`;
}

// Arrow function
const square = x => x * x;

// Async/Await
async function fetchData(url) {
  const res = await fetch(url);
  return await res.json();
}
\`\`\`

---

### ✅ TypeScript

\`\`\`ts
type User = {
  id: number;
  name: string;
  isAdmin?: boolean;
};

function getUser(id: number): User {
  return { id, name: "Alice" };
}
\`\`\`

---

### ✅ Python

\`\`\`python
def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

class Greeter:
    def __init__(self, name):
        self.name = name

    def greet(self):
        print(f"Hello, {self.name}")
\`\`\`

---

### ✅ Bash

\`\`\`bash
#!/bin/bash
echo "Starting deployment..."

if [ -f ".env" ]; then
  export $(cat .env | xargs)
fi

npm install && npm run build
\`\`\`

---

### ✅ C++

\`\`\`cpp
#include <iostream>
#include <vector>

int main() {
  std::vector<int> nums = {1, 2, 3, 4};
  for (int n : nums) {
    std::cout << n << std::endl;
  }
  return 0;
}
\`\`\`

---

### ✅ HTML + CSS

\`\`\`html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Test</title>
  <style>
    body { font-family: sans-serif; background: #f0f0f0; }
  </style>
</head>
<body>
  <h1>Hello World</h1>
</body>
</html>
\`\`\`

---

### ✅ JSON

\`\`\`json
{
  "name": "react-syntax-test",
  "version": "1.0.0",
  "dependencies": {
    "react": "^18.2.0"
  }
}
\`\`\`

---

### ✅ Rust

\`\`\`rust
fn main() {
    let nums = vec![1, 2, 3];
    for n in nums {
        println!("{}", n);
    }
}
\`\`\`

---

### ✅ SQL

\`\`\`sql
SELECT id, name
FROM users
WHERE active = true
ORDER BY created_at DESC;
\`\`\`

---

### ✅ YAML

\`\`\`yaml
version: '3'
services:
  app:
    build: .
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
\`\`\`

---

### ✅ Go

\`\`\`go
package main

import "fmt"

func main() {
    fmt.Println("Hello, Go!")
}
\`\`\`

---

### ✅ Java

\`\`\`java
public class HelloWorld {
    public static void main(String[] args) {
        System.out.println("Hello, Java!");
    }
}
\`\`\`

---

### ✅ PHP

\`\`\`php
<?php
echo "Hello, PHP!";
?>
\`\`\`

---

### ✅ Kotlin

\`\`\`kotlin
fun main() {
    println("Hello, Kotlin!")
}
\`\`\`

---

### ✅ Swift

\`\`\`swift
import Foundation

print("Hello, Swift!")
\`\`\`
`

/** Reasoning of the mock model's `think` answers, streamed one chunk at a time. */
export const thinkReasoningChunks = ['**Reading the question**\n\n', 'The user wants a mock answer', ' after some mock thinking.']

export const thinkTestAnswer = 'This is the mock answer after thinking.'

/** System prompt of the agent run by the `mock_subagent` tool. The mock model answers it with text and a `mock_lookup` call. */
export const mockSubagentSystemPrompt = 'mock subagent'

/** Task the mock model gives `mock_subagent` for a bare `subagent` message. */
export const mockSubagentTask = 'Find the mock facts'

export const mockSubagentLeadIn = 'Let me look that up.'

/** Token usage the mock model reports for the subagent's tool call, so tests can tell it from the main agent's (zero) usage. */
export const mockSubagentUsage = { input_tokens: 12, output_tokens: 7, total_tokens: 19 }

/** Lead-in the mock model writes before its `present_quiz` call. */
export const mockQuizLeadIn = "Let's check what you remember."

/** The quiz of the mock `quiz` prefix. Nothing in it may contain "fail", which makes the reply to an answer fail. */
export const mockQuiz = {
  question: 'Which of these numbers is a prime number?',
  options: [
    { id: 'a', text: '4' },
    { id: 'b', text: '7' },
    { id: 'c', text: '9' },
  ],
  multiSelect: false,
  correct: ['b'],
  explanation: '7 is only divisible by 1 and itself, while 4 = 2 · 2 and 9 = 3 · 3.',
  concept: 'prime numbers',
}

/** The quiz of the mock `quiz multi` prefix. */
export const mockMultiQuiz = {
  question: 'Which of these numbers are even?',
  options: [
    { id: 'a', text: '2' },
    { id: 'b', text: '3' },
    { id: 'c', text: '4' },
  ],
  multiSelect: true,
  correct: ['a', 'c'],
  explanation: 'Even numbers are divisible by 2: 2 and 4 are, 3 is not.',
  concept: 'even numbers',
}

/** The mock model's deterministic reply to a quiz answer, given the `Result:` line of the answer text. */
export const mockQuizReply = (result: string) => `Thanks for answering the quiz! Result: ${result}.`
