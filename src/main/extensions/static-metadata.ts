import type * as TS from 'typescript';

const FRAMEWORK_ENUM_VALUES: Record<string, unknown> = {
  'OS.Windows': 'windows',
  'OS.Linux': 'linux',
  'OS.MacOS': 'macos',
};

type StaticMetadata = Record<string, unknown> & { name: string; version: string };

export const parseStaticMetadata = (ts: typeof TS, filePath: string, fileContent: string): StaticMetadata | null => {
  const findVariableDeclaration = (sourceFile: TS.SourceFile, variableName: string): TS.ObjectLiteralExpression | null => {
    let objectLiteral: TS.ObjectLiteralExpression | null = null;

    const visitor = (node: TS.Node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === variableName &&
        node.initializer &&
        ts.isObjectLiteralExpression(node.initializer)
      ) {
        objectLiteral = node.initializer;
      }
      ts.forEachChild(node, visitor);
    };

    visitor(sourceFile);
    return objectLiteral;
  };

  const collectEnumValues = (sourceFile: TS.SourceFile): Record<string, unknown> => {
    const values: Record<string, unknown> = { ...FRAMEWORK_ENUM_VALUES };

    const visitor = (node: TS.Node) => {
      if (ts.isEnumDeclaration(node) && node.name) {
        const enumName = node.name.text;
        let autoValue = 0;
        for (const member of node.members) {
          const memberName = ts.isIdentifier(member.name) || ts.isStringLiteral(member.name) ? member.name.text : member.name.getText();
          const key = `${enumName}.${memberName}`;
          if (member.initializer) {
            const parsed = parsePropertyValue(member.initializer, values);
            values[key] = parsed;
            if (typeof parsed === 'number') {
              autoValue = parsed + 1;
            }
          } else {
            values[key] = autoValue;
            autoValue++;
          }
        }
      }
      ts.forEachChild(node, visitor);
    };

    visitor(sourceFile);
    return values;
  };

  const parseObjectLiteral = (node: TS.ObjectLiteralExpression, enumValues: Record<string, unknown>): Record<string, unknown> => {
    const result: Record<string, unknown> = Object.create(null);

    for (const property of node.properties) {
      if (ts.isPropertyAssignment(property)) {
        const name = ts.isIdentifier(property.name) ? property.name.text : ts.isStringLiteral(property.name) ? property.name.text : null;

        if (name) {
          result[name] = parsePropertyValue(property.initializer, enumValues);
        }
      }
    }

    return result;
  };

  const parsePropertyValue = (node: TS.Node, enumValues: Record<string, unknown>): unknown => {
    if (ts.isStringLiteral(node)) {
      return node.text;
    } else if (ts.isNumericLiteral(node)) {
      return Number(node.text);
    } else if (node.kind === ts.SyntaxKind.TrueKeyword) {
      return true;
    } else if (node.kind === ts.SyntaxKind.FalseKeyword) {
      return false;
    } else if (node.kind === ts.SyntaxKind.NullKeyword) {
      return null;
    } else if (ts.isPropertyAccessExpression(node)) {
      const exprText = ts.isIdentifier(node.expression) ? node.expression.text : node.expression.getText();
      const key = `${exprText}.${node.name.text}`;
      if (key in enumValues) {
        return enumValues[key];
      }
      return undefined;
    } else if (ts.isArrayLiteralExpression(node)) {
      return node.elements.map((elem) => parsePropertyValue(elem, enumValues));
    } else if (ts.isObjectLiteralExpression(node)) {
      return parseObjectLiteral(node, enumValues);
    }

    return undefined;
  };

  const sourceFile = ts.createSourceFile(filePath, fileContent, ts.ScriptTarget.ESNext, true);

  let metadata: StaticMetadata | null = null;
  const enumValues = collectEnumValues(sourceFile);

  const visitor = (node: TS.Node) => {
    if (
      ts.isPropertyDeclaration(node) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'metadata'
    ) {
      if (node.initializer) {
        let objectLiteral: TS.ObjectLiteralExpression | null = null;

        if (ts.isObjectLiteralExpression(node.initializer)) {
          objectLiteral = node.initializer;
        } else if (ts.isIdentifier(node.initializer)) {
          const variableName = node.initializer.text;
          objectLiteral = findVariableDeclaration(sourceFile, variableName);
        }

        if (objectLiteral) {
          const parsed = parseObjectLiteral(objectLiteral, enumValues);
          if (parsed && typeof parsed.name === 'string' && typeof parsed.version === 'string') {
            metadata = parsed as StaticMetadata;
          }
        }
      }
    }
    ts.forEachChild(node, visitor);
  };

  visitor(sourceFile);
  return metadata;
};
