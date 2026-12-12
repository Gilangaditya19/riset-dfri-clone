export const MONEY_ZERO_TOLERANCE = 0.005;

const decimalMoneyFormat = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 2 });

export function compareMoney(left, right) {
  const difference = left - right;
  return Math.abs(difference) < MONEY_ZERO_TOLERANCE ? 0 : Math.sign(difference);
}

export function snapMoneyToZero(amount) {
  return compareMoney(amount, 0) === 0 ? 0 : amount;
}

export function roundMoney(amount) {
  return Number(decimalMoneyFormat.format(amount)) || 0;
}
