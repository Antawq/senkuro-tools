import { Kind, type FieldNode, type ObjectFieldNode, type ValueNode, type VariableDefinitionNode, type VariableNode } from '@0no-co/graphql.web';

export const HEAD_ALIAS = 'head';
export const TAIL_ALIAS = 'tail';
export const TAIL_CURSOR_VARIABLE = 'tailAfter';
export const TAIL_DIRECTION_VARIABLE = 'tailDirection';

const CURSOR_ARGUMENT = 'after';
const ORDER_ARGUMENT = 'orderBy';
const DIRECTION_FIELD = 'direction';

const nameOf = (name: string) => ({ kind: Kind.NAME, value: name }) as const;

const variableOf = (name: string): VariableNode => ({ kind: Kind.VARIABLE, name: nameOf(name) });

const cursorDefinition: VariableDefinitionNode = {
  kind: Kind.VARIABLE_DEFINITION,
  variable: variableOf(TAIL_CURSOR_VARIABLE),
  type: { kind: Kind.NAMED_TYPE, name: nameOf('String') },
};

const directionDefinition: VariableDefinitionNode = {
  kind: Kind.VARIABLE_DEFINITION,
  variable: variableOf(TAIL_DIRECTION_VARIABLE),
  type: { kind: Kind.NON_NULL_TYPE, type: { kind: Kind.NAMED_TYPE, name: nameOf('OrderDirection') } },
};

export const TAIL_VARIABLES: readonly VariableDefinitionNode[] = [cursorDefinition, directionDefinition];

const isDirection = (orderField: ObjectFieldNode): boolean => orderField.name.value === DIRECTION_FIELD;

const argumentOf = (field: FieldNode, name: string): ValueNode | undefined => field.arguments?.find((argument) => argument.name.value === name)?.value;

export function hasTwoEnds(field: FieldNode): boolean {
  const order = argumentOf(field, ORDER_ARGUMENT);
  return argumentOf(field, CURSOR_ARGUMENT)?.kind === Kind.VARIABLE && order?.kind === Kind.OBJECT && order.fields.some(isDirection);
}

function withTailDirection(order: ValueNode): ValueNode {
  if (order.kind !== Kind.OBJECT) return order;
  const fields = order.fields.map((orderField) => (isDirection(orderField) ? { ...orderField, value: variableOf(TAIL_DIRECTION_VARIABLE) } : orderField));
  return { ...order, fields };
}

const fromTail = (field: FieldNode): FieldNode => ({
  ...field,
  arguments: field.arguments?.map((argument) => {
    if (argument.name.value === CURSOR_ARGUMENT) return { ...argument, value: variableOf(TAIL_CURSOR_VARIABLE) };
    return argument.name.value === ORDER_ARGUMENT ? { ...argument, value: withTailDirection(argument.value) } : argument;
  }),
});

export const bothEndsOf = (field: FieldNode): FieldNode[] => [
  { ...field, alias: nameOf(HEAD_ALIAS) },
  { ...fromTail(field), alias: nameOf(TAIL_ALIAS) },
];
