/**
 * Finds the top-level functions in the user's code that can be measured, with
 * their parameter names, and notes which ones the top-level code calls (the
 * likely "main" function to pick by default).
 */

import traverse from "@babel/traverse";
import * as t from "@babel/types";
import { parseCode } from "../services/parser";

export interface MeasurableFunction {
  name: string;
  params: string[];
  line: number;
  calledAtTopLevel: boolean;
}

function paramName(p: t.Node, i: number): string {
  if (t.isIdentifier(p)) return p.name;
  if (t.isAssignmentPattern(p) && t.isIdentifier(p.left)) return p.left.name;
  if (t.isRestElement(p) && t.isIdentifier(p.argument)) return p.argument.name;
  return `arg${i + 1}`;
}

export function findMeasurableFunctions(code: string): MeasurableFunction[] {
  const parsed = parseCode(code);
  if (!parsed.success) return [];

  const found: MeasurableFunction[] = [];
  const add = (name: string, fn: t.Function, line: number) =>
    found.push({ name, params: fn.params.map(paramName), line, calledAtTopLevel: false });

  for (let stmt of parsed.ast.program.body) {
    if ((t.isExportNamedDeclaration(stmt) || t.isExportDefaultDeclaration(stmt)) && stmt.declaration) {
      stmt = stmt.declaration as t.Statement;
    }
    if (t.isFunctionDeclaration(stmt) && stmt.id && !stmt.async && !stmt.generator) {
      add(stmt.id.name, stmt, stmt.loc?.start.line ?? 0);
    } else if (t.isVariableDeclaration(stmt)) {
      for (const d of stmt.declarations) {
        if (
          t.isIdentifier(d.id) &&
          (t.isArrowFunctionExpression(d.init) || t.isFunctionExpression(d.init)) &&
          !d.init.async &&
          !d.init.generator
        ) {
          add(d.id.name, d.init, d.loc?.start.line ?? 0);
        }
      }
    }
  }

  const called = new Set<string>();
  traverse(parsed.ast, {
    Function(path) {
      path.skip(); // only calls made by top-level code
    },
    CallExpression(path) {
      if (t.isIdentifier(path.node.callee)) called.add(path.node.callee.name);
    },
  });
  for (const f of found) f.calledAtTopLevel = called.has(f.name);
  return found;
}

/** The function to select first: one the top-level code calls, else the first. */
export function defaultFunction(fns: MeasurableFunction[]): MeasurableFunction | undefined {
  return fns.find((f) => f.calledAtTopLevel) ?? fns[0];
}
