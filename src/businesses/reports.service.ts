import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type Row = Record<string, any>;

/**
 * Consultas de solo lectura sobre la copia del negocio en la nube (las mismas tablas que en las apps).
 * Importes en céntimos de la moneda base y cantidades en milésimas de la unidad, como en las apps;
 * fechas en milisegundos desde 1970.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private async table(businessId: string, tbl: string): Promise<Row[]> {
    const rows = await this.prisma.syncRow.findMany({ where: { businessId, tbl }, select: { data: true } });
    return rows.map((r) => r.data as Row);
  }

  /** Documentos de unos tipos creados entre [from] y [to). */
  private async documents(businessId: string, types: string[], from: number, to: number): Promise<Row[]> {
    const rows = await this.prisma.$queryRaw<{ data: Row }[]>`
      SELECT "data" FROM "SyncRow"
      WHERE "businessId" = ${businessId} AND "tbl" = 'document'
        AND ("data"->>'type') = ANY(${types})
        AND ("data"->>'created_at')::bigint >= ${BigInt(from)} AND ("data"->>'created_at')::bigint < ${BigInt(to)}
      ORDER BY ("data"->>'created_at')::bigint DESC`;
    return rows.map((r) => r.data);
  }

  private async paymentsOf(businessId: string, documentIds: string[]): Promise<Row[]> {
    if (documentIds.length === 0) return [];
    const rows = await this.prisma.$queryRaw<{ data: Row }[]>`
      SELECT "data" FROM "SyncRow"
      WHERE "businessId" = ${businessId} AND "tbl" = 'payment' AND ("data"->>'document_id') = ANY(${documentIds})`;
    return rows.map((r) => r.data);
  }

  private names(rows: Row[], key = 'id', label = 'name'): Map<string, string> {
    return new Map(rows.map((r) => [String(r[key]), String(r[label] ?? '')]));
  }

  async locations(businessId: string) {
    return (await this.table(businessId, 'location'))
      .filter((l) => l['deleted_at'] == null)
      .map((l) => ({ id: l['id'], name: l['name'], kind: l['kind'], active: l['active'] === 1 }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  }

  async products(businessId: string) {
    const [products, categories, units, stock] = await Promise.all([
      this.table(businessId, 'product'),
      this.table(businessId, 'category'),
      this.table(businessId, 'unit'),
      this.stockTotals(businessId),
    ]);
    const cat = this.names(categories);
    const unit = this.names(units, 'id', 'abbreviation');
    return products
      .filter((p) => p['deleted_at'] == null)
      .map((p) => ({
        id: p['id'],
        name: p['name'],
        category: p['category_id'] ? cat.get(String(p['category_id'])) ?? null : null,
        unit: unit.get(String(p['unit_id'])) ?? '',
        barcode: p['barcode'] ?? null,
        priceCents: p['price_cents'] ?? 0,
        costCents: p['cost_cents'] ?? 0,
        active: p['active'] === 1,
        stockMilli: stock.get(String(p['id'])) ?? 0,
      }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  }

  /** Existencias calculadas con los movimientos (como en las apps), por producto y ubicación. */
  async stock(businessId: string, locationId?: string) {
    const rows = await this.prisma.$queryRaw<{ product_id: string; location_id: string; qty: bigint }[]>`
      SELECT ("data"->>'product_id') AS product_id, ("data"->>'location_id') AS location_id,
             SUM(("data"->>'qty_delta_milli')::bigint) AS qty
      FROM "SyncRow" WHERE "businessId" = ${businessId} AND "tbl" = 'inventory_movement'
      GROUP BY 1, 2`;
    const [products, locations, units] = await Promise.all([
      this.table(businessId, 'product'), this.table(businessId, 'location'), this.table(businessId, 'unit'),
    ]);
    const product = new Map(products.map((p) => [String(p['id']), p]));
    const loc = this.names(locations);
    const unit = this.names(units, 'id', 'abbreviation');
    return rows
      .filter((r) => !locationId || r.location_id === locationId)
      .map((r) => {
        const p = product.get(r.product_id);
        const qty = Number(r.qty);
        return {
          productId: r.product_id,
          product: p?.['name'] ?? 'Producto',
          unit: p ? unit.get(String(p['unit_id'])) ?? '' : '',
          locationId: r.location_id,
          location: loc.get(r.location_id) ?? '—',
          qtyMilli: qty,
          valueCents: Math.round((Math.max(0, qty) * Number(p?.['cost_cents'] ?? 0)) / 1000),
          minMilli: Number(p?.['min_stock_milli'] ?? 0),
        };
      })
      .sort((a, b) => a.location.localeCompare(b.location, 'es') || String(a.product).localeCompare(String(b.product), 'es'));
  }

  private async stockTotals(businessId: string): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<{ product_id: string; qty: bigint }[]>`
      SELECT ("data"->>'product_id') AS product_id, SUM(("data"->>'qty_delta_milli')::bigint) AS qty
      FROM "SyncRow" WHERE "businessId" = ${businessId} AND "tbl" = 'inventory_movement' GROUP BY 1`;
    return new Map(rows.map((r) => [r.product_id, Number(r.qty)]));
  }

  /** Ventas del período, con su área, quién vendió y cómo se pagó. */
  async sales(businessId: string, from: number, to: number, locationId?: string) {
    const docs = (await this.documents(businessId, ['SALE'], from, to)).filter((d) => !locationId || d['location_from_id'] === locationId);
    const [payments, locations, users] = await Promise.all([
      this.paymentsOf(businessId, docs.map((d) => String(d['id']))),
      this.table(businessId, 'location'),
      this.table(businessId, 'app_user'),
    ]);
    const loc = this.names(locations);
    const user = this.names(users);
    const byDoc = new Map<string, Row[]>();
    for (const p of payments) {
      const k = String(p['document_id']);
      if (!byDoc.has(k)) byDoc.set(k, []);
      byDoc.get(k)!.push(p);
    }
    return docs.map((d) => ({
      id: d['id'],
      number: d['number'],
      device: d['origin_device'],
      status: d['status'],
      createdAt: d['created_at'],
      location: loc.get(String(d['location_from_id'])) ?? '—',
      seller: user.get(String(d['user_id'])) ?? '—',
      totalCents: d['total_cents'] ?? 0,
      discountCents: d['discount_cents'] ?? 0,
      surchargeCents: d['surcharge_cents'] ?? 0,
      payments: (byDoc.get(String(d['id'])) ?? []).map((p) => ({
        method: p['method'], amountCents: p['amount_cents'] ?? 0, currency: p['currency_code'] ?? null, reference: p['reference'] ?? null,
      })),
    }));
  }

  /** Resumen del período: ventas, devoluciones, formas de pago, por área y cajas abiertas. */
  async summary(businessId: string, from: number, to: number) {
    const docs = await this.documents(businessId, ['SALE', 'SALE_RETURN'], from, to);
    const confirmed = docs.filter((d) => d['status'] === 'CONFIRMED');
    const sales = confirmed.filter((d) => d['type'] === 'SALE');
    const returns = confirmed.filter((d) => d['type'] === 'SALE_RETURN');
    const [payments, locations, cash] = await Promise.all([
      this.paymentsOf(businessId, sales.map((d) => String(d['id']))),
      this.table(businessId, 'location'),
      this.table(businessId, 'cash_session'),
    ]);
    const loc = this.names(locations);
    const byMethod: Record<string, number> = {};
    for (const p of payments) byMethod[String(p['method'])] = (byMethod[String(p['method'])] ?? 0) + Number(p['amount_cents'] ?? 0);
    const byArea = new Map<string, { area: string; count: number; totalCents: number }>();
    for (const s of sales) {
      const id = String(s['location_from_id']);
      const e = byArea.get(id) ?? { area: loc.get(id) ?? '—', count: 0, totalCents: 0 };
      e.count++;
      e.totalCents += Number(s['total_cents'] ?? 0);
      byArea.set(id, e);
    }
    return {
      from,
      to,
      salesCount: sales.length,
      salesCents: sales.reduce((t, s) => t + Number(s['total_cents'] ?? 0), 0),
      cancelledCount: docs.filter((d) => d['type'] === 'SALE' && d['status'] === 'CANCELLED').length,
      returnsCents: returns.reduce((t, s) => t + Number(s['total_cents'] ?? 0), 0),
      byPaymentMethod: byMethod,
      byArea: [...byArea.values()].sort((a, b) => b.totalCents - a.totalCents),
      openCashSessions: cash.filter((c) => c['closed_at'] == null).map((c) => ({
        id: c['id'], area: loc.get(String(c['location_id'])) ?? '—', openedAt: c['opened_at'], openingCents: c['opening_cents'] ?? 0,
      })),
    };
  }

  /** Cajas abiertas o cerradas en el período, con el arqueo. */
  async cashSessions(businessId: string, from: number, to: number) {
    const [cash, locations, users] = await Promise.all([
      this.table(businessId, 'cash_session'), this.table(businessId, 'location'), this.table(businessId, 'app_user'),
    ]);
    const loc = this.names(locations);
    const user = this.names(users);
    return cash
      .filter((c) => Number(c['opened_at']) < to && (c['closed_at'] == null || Number(c['closed_at']) >= from))
      .sort((a, b) => Number(b['opened_at']) - Number(a['opened_at']))
      .map((c) => ({
        id: c['id'],
        area: loc.get(String(c['location_id'])) ?? '—',
        openedBy: user.get(String(c['user_id'])) ?? '—',
        openedAt: c['opened_at'],
        openingCents: c['opening_cents'] ?? 0,
        closedAt: c['closed_at'] ?? null,
        closedBy: c['closed_by'] ? user.get(String(c['closed_by'])) ?? '—' : null,
        expectedCents: c['expected_cents'] ?? null,
        countedCents: c['counted_cents'] ?? null,
        differenceCents: c['counted_cents'] != null && c['expected_cents'] != null ? Number(c['counted_cents']) - Number(c['expected_cents']) : null,
        notes: c['notes'] ?? null,
      }));
  }
}
