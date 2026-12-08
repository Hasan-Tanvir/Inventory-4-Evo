import { Order, Product, ProductStockEntry, ProductStockTransfer } from '@/types';

type Location = 'dhaka' | 'chittagong';

export interface StockTotals {
  dhaka: number;
  chittagong: number;
  total: number;
}

export interface ProductStockDailyRow {
  product: Product;
  date: string;
  openingStock: StockTotals;
  added: StockTotals;
  sold: StockTotals;
  transferredIn: StockTotals;
  transferredOut: StockTotals;
  closingStock: StockTotals;
}

interface DailyMovement {
  added: Record<Location, number>;
  sold: Record<Location, number>;
  transferredIn: Record<Location, number>;
  transferredOut: Record<Location, number>;
}

const emptyLocations = (): Record<Location, number> => ({ dhaka: 0, chittagong: 0 });

const amount = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const isLocation = (value: string): value is Location =>
  value === 'dhaka' || value === 'chittagong';

const totals = (values: Record<Location, number>): StockTotals => ({
  dhaka: values.dhaka,
  chittagong: values.chittagong,
  total: values.dhaka + values.chittagong
});

const addMovement = (
  byProduct: Map<string, Map<string, DailyMovement>>,
  productId: string,
  date: string,
  field: keyof DailyMovement,
  location: Location,
  quantity: number
) => {
  if (!productId || !date || quantity <= 0) return;
  let byDate = byProduct.get(productId);
  if (!byDate) {
    byDate = new Map();
    byProduct.set(productId, byDate);
  }
  let movement = byDate.get(date);
  if (!movement) {
    movement = {
      added: emptyLocations(),
      sold: emptyLocations(),
      transferredIn: emptyLocations(),
      transferredOut: emptyLocations()
    };
    byDate.set(date, movement);
  }
  movement[field][location] += quantity;
};

const nextDate = (date: string) => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
};

export const calculateDailyProductStockStatement = (
  products: Product[],
  entries: ProductStockEntry[],
  transfers: ProductStockTransfer[],
  orders: Order[],
  startDate: string,
  endDate: string
): ProductStockDailyRow[] => {
  if (!startDate || !endDate || startDate > endDate) return [];

  const movementsByProduct = new Map<string, Map<string, DailyMovement>>();
  const baselineDateByProduct = new Map(
    products.map(product => [product.id, product.stockBaseline?.date || startDate])
  );
  const isAfterBaseline = (productId: string, date: string) =>
    date >= (baselineDateByProduct.get(productId) || startDate);

  entries.forEach(entry => {
    const quantity = amount(entry.quantity);
    if (quantity > 0 && isLocation(entry.location) && isAfterBaseline(entry.productId, entry.date)) {
      addMovement(movementsByProduct, entry.productId, entry.date, 'added', entry.location, quantity);
    }
  });

  transfers.forEach(transfer => {
    const quantity = amount(transfer.quantity);
    if (!quantity || transfer.variantId || !isLocation(transfer.from) || !isLocation(transfer.to)
      || !isAfterBaseline(transfer.productId, transfer.date)) return;
    addMovement(movementsByProduct, transfer.productId, transfer.date, 'transferredOut', transfer.from, quantity);
    addMovement(movementsByProduct, transfer.productId, transfer.date, 'transferredIn', transfer.to, quantity);
  });

  orders.forEach(order => {
    if (!order || order.isQuote || order.status !== 'approved' || !Array.isArray(order.items)) return;
    order.items.forEach(item => {
      if (!item || item.variantId || item.variantSelections?.length) return;
      const locationValue = item.location || order.inventorySource || 'chittagong';
      if (!isLocation(locationValue) || !isAfterBaseline(item.productId, order.date)) return;
      addMovement(movementsByProduct, item.productId, order.date, 'sold', locationValue, amount(item.quantity));
    });
  });

  const rows: ProductStockDailyRow[] = [];
  products
    .filter(product => product && product.status !== 'inactive')
    .forEach(product => {
      const byDate = movementsByProduct.get(product.id) || new Map<string, DailyMovement>();
      const baselineDate = product.stockBaseline?.date || startDate;
      const firstDate = startDate < baselineDate ? baselineDate : startDate;
      if (firstDate > endDate) return;
      const dates = Array.from(byDate.keys())
        .filter(date => date >= baselineDate && date <= endDate)
        .sort();
      const opening: Record<Location, number> = {
        dhaka: Math.max(0, amount(product.stockBaseline?.dhaka)),
        chittagong: Math.max(0, amount(product.stockBaseline?.chittagong))
      };
      let dateIndex = 0;

      while (dateIndex < dates.length && dates[dateIndex] < firstDate) {
        const movement = byDate.get(dates[dateIndex])!;
        (['dhaka', 'chittagong'] as const).forEach(location => {
          opening[location] = Math.max(
            0,
            opening[location]
              + movement.added[location]
              + movement.transferredIn[location]
              - movement.sold[location]
              - movement.transferredOut[location]
          );
        });
        dateIndex++;
      }

      for (let date = firstDate; date <= endDate; date = nextDate(date)) {
        const movement = byDate.get(date) || {
          added: emptyLocations(),
          sold: emptyLocations(),
          transferredIn: emptyLocations(),
          transferredOut: emptyLocations()
        };
        const openingForDay = { ...opening };
        (['dhaka', 'chittagong'] as const).forEach(location => {
          opening[location] = Math.max(
            0,
            openingForDay[location]
              + movement.added[location]
              + movement.transferredIn[location]
              - movement.sold[location]
              - movement.transferredOut[location]
          );
        });
        rows.push({
          product,
          date,
          openingStock: totals(openingForDay),
          added: totals(movement.added),
          sold: totals(movement.sold),
          transferredIn: totals(movement.transferredIn),
          transferredOut: totals(movement.transferredOut),
          closingStock: totals(opening)
        });
      }
    });

  return rows;
};
