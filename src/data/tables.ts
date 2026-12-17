// Generado del esquema de Colmado (base de datos v15 de las apps). No editar a mano: si la app cambia
// sus tablas, se regenera junto con prisma/schema.prisma.

export type ColumnType = 'text' | 'int';

export interface ColumnMeta {
  name: string;
  type: ColumnType;
  notNull: boolean;
  default?: string | number;
}

export interface TableMeta {
  name: string;
  /** Clave de la fila en la app (null: tablas hijas). */
  key: string | null;
  /** Regla de mezcla de la sincronización (null: tablas que no viajan). */
  kind: 'LWW' | 'IMMUTABLE' | 'DOCUMENT' | null;
  synced: boolean;
  columns: ColumnMeta[];
}

export const SCHEMA_VERSION = 15;

export const TABLES: TableMeta[] = [
  {
    "name": "device",
    "key": "code",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "code",
        "type": "text",
        "notNull": true
      },
      {
        "name": "number",
        "type": "int",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "setting",
    "key": "key",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "key",
        "type": "text",
        "notNull": true
      },
      {
        "name": "value",
        "type": "text",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      }
    ]
  },
  {
    "name": "currency",
    "key": "code",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "code",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "symbol",
        "type": "text",
        "notNull": true
      },
      {
        "name": "is_base",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "location",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "kind",
        "type": "text",
        "notNull": true
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "category",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "parent_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "unit",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "abbreviation",
        "type": "text",
        "notNull": true
      },
      {
        "name": "allows_decimals",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "adjustment_reason",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "direction",
        "type": "text",
        "notNull": true
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "app_user",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "role",
        "type": "text",
        "notNull": true
      },
      {
        "name": "pin_hash",
        "type": "text",
        "notNull": true
      },
      {
        "name": "pin_salt",
        "type": "text",
        "notNull": true
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "party",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "kind",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "phone",
        "type": "text",
        "notNull": false
      },
      {
        "name": "email",
        "type": "text",
        "notNull": false
      },
      {
        "name": "tax_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "product",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "name",
        "type": "text",
        "notNull": true
      },
      {
        "name": "category_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "unit_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "barcode",
        "type": "text",
        "notNull": false
      },
      {
        "name": "cost_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "price_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "min_stock_milli",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "max_stock_milli",
        "type": "int",
        "notNull": false
      },
      {
        "name": "favorite",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "image_path",
        "type": "text",
        "notNull": false
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      },
      {
        "name": "unbundle_into_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "unbundle_qty_milli",
        "type": "int",
        "notNull": false
      }
    ]
  },
  {
    "name": "recipe",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "yield_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "labor_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "energy_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "other_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "margin_bp",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "recipe_line",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "recipe_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "qty_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "purchase_order",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "number",
        "type": "int",
        "notNull": true
      },
      {
        "name": "supplier_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "expected_on",
        "type": "text",
        "notNull": false
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "purchase_order_line",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "order_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "line_no",
        "type": "int",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "qty_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "unit_cost_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "received_milli",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "exchange_rate",
    "key": "id",
    "kind": "IMMUTABLE",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "currency_code",
        "type": "text",
        "notNull": true
      },
      {
        "name": "rate_micro",
        "type": "int",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "cash_session",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "opened_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "opening_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "closed_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "expected_cents",
        "type": "int",
        "notNull": false
      },
      {
        "name": "counted_cents",
        "type": "int",
        "notNull": false
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      },
      {
        "name": "closed_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "closing_stock",
        "type": "text",
        "notNull": false
      }
    ]
  },
  {
    "name": "document",
    "key": "id",
    "kind": "DOCUMENT",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "type",
        "type": "text",
        "notNull": true
      },
      {
        "name": "number",
        "type": "int",
        "notNull": true
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_from_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "location_to_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "party_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "cash_session_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "related_document_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "reason",
        "type": "text",
        "notNull": false
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "subtotal_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "discount_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "total_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "confirmed_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "cancelled_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "cancelled_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "cancel_reason",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "deleted_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      },
      {
        "name": "surcharge_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "reason_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "purchase_order_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "currency_code",
        "type": "text",
        "notNull": false
      },
      {
        "name": "exchange_rate_micro",
        "type": "int",
        "notNull": false
      }
    ]
  },
  {
    "name": "document_line",
    "key": "id",
    "kind": "IMMUTABLE",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "line_no",
        "type": "int",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "qty_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "unit_price_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "unit_cost_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "discount_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "total_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      },
      {
        "name": "expires_on",
        "type": "text",
        "notNull": false
      },
      {
        "name": "planned_qty_milli",
        "type": "int",
        "notNull": false
      },
      {
        "name": "foreign_cost_cents",
        "type": "int",
        "notNull": false
      }
    ]
  },
  {
    "name": "supply_request",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "number",
        "type": "int",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "answered_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "answered_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "answer",
        "type": "text",
        "notNull": false
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "supply_request_line",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "request_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "line_no",
        "type": "int",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "qty_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "payment",
    "key": "id",
    "kind": "IMMUTABLE",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "method",
        "type": "text",
        "notNull": true
      },
      {
        "name": "amount_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "received_cents",
        "type": "int",
        "notNull": false
      },
      {
        "name": "change_cents",
        "type": "int",
        "notNull": false
      },
      {
        "name": "reference",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      },
      {
        "name": "currency_code",
        "type": "text",
        "notNull": false
      },
      {
        "name": "rate_micro",
        "type": "int",
        "notNull": false
      },
      {
        "name": "amount_currency_cents",
        "type": "int",
        "notNull": false
      },
      {
        "name": "surcharge_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "payer_phone",
        "type": "text",
        "notNull": false
      }
    ]
  },
  {
    "name": "cost_change",
    "key": "id",
    "kind": "IMMUTABLE",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "qty_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "purchase_cost_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "cost_before_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "cost_after_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "stock_before_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "method",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "inventory_movement",
    "key": "id",
    "kind": "IMMUTABLE",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "document_line_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "qty_delta_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "balance_after_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "currency_purchase",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "cash_session_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "currency_code",
        "type": "text",
        "notNull": true
      },
      {
        "name": "amount_currency_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "rate_micro",
        "type": "int",
        "notNull": true
      },
      {
        "name": "base_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true,
        "default": "CONFIRMED"
      },
      {
        "name": "cancelled_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "cancelled_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "customer_payment",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "party_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "cash_session_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "method",
        "type": "text",
        "notNull": true
      },
      {
        "name": "amount_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true,
        "default": "CONFIRMED"
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      },
      {
        "name": "reference",
        "type": "text",
        "notNull": false
      },
      {
        "name": "payer_phone",
        "type": "text",
        "notNull": false
      }
    ]
  },
  {
    "name": "stock_count",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "closed_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "stock_count_line",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "count_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "system_milli",
        "type": "int",
        "notNull": true
      },
      {
        "name": "counted_milli",
        "type": "int",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "audit_log",
    "key": "id",
    "kind": "IMMUTABLE",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "action",
        "type": "text",
        "notNull": true
      },
      {
        "name": "entity",
        "type": "text",
        "notNull": false
      },
      {
        "name": "entity_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "details",
        "type": "text",
        "notNull": false
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "staff_profile",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "full_name",
        "type": "text",
        "notNull": false
      },
      {
        "name": "id_card",
        "type": "text",
        "notNull": false
      },
      {
        "name": "phone",
        "type": "text",
        "notNull": false
      },
      {
        "name": "job_title",
        "type": "text",
        "notNull": false
      },
      {
        "name": "hired_on",
        "type": "text",
        "notNull": false
      },
      {
        "name": "left_on",
        "type": "text",
        "notNull": false
      },
      {
        "name": "pay_account",
        "type": "text",
        "notNull": false
      },
      {
        "name": "monthly_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "per_shift_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "per_hour_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "commission_bp",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "commission_base",
        "type": "text",
        "notNull": true,
        "default": "SHIFT_SALES"
      },
      {
        "name": "active",
        "type": "int",
        "notNull": true,
        "default": 1
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "staff_attendance",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "check_in",
        "type": "int",
        "notNull": true
      },
      {
        "name": "check_out",
        "type": "int",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "staff_charge",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "kind",
        "type": "text",
        "notNull": true
      },
      {
        "name": "cash_session_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "document_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "amount_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "remaining_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "description",
        "type": "text",
        "notNull": false
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "payroll_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "staff_advance",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "amount_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "remaining_cents",
        "type": "int",
        "notNull": true
      },
      {
        "name": "method",
        "type": "text",
        "notNull": true
      },
      {
        "name": "cash_session_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "payroll_id",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "payroll",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "number",
        "type": "int",
        "notNull": true
      },
      {
        "name": "period_from",
        "type": "int",
        "notNull": true
      },
      {
        "name": "period_to",
        "type": "int",
        "notNull": true
      },
      {
        "name": "status",
        "type": "text",
        "notNull": true
      },
      {
        "name": "gross_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "deductions_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "net_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "approved_by",
        "type": "text",
        "notNull": false
      },
      {
        "name": "approved_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "paid_at",
        "type": "int",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "payroll_line",
    "key": "id",
    "kind": "LWW",
    "synced": true,
    "columns": [
      {
        "name": "id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "payroll_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "shifts",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "hours_milli",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "sales_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "fixed_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "shift_pay_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "hour_pay_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "commission_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "bonus_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "gross_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "legal_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "legal_detail",
        "type": "text",
        "notNull": false
      },
      {
        "name": "advances_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "charges_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "net_cents",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "notes",
        "type": "text",
        "notNull": false
      },
      {
        "name": "created_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      },
      {
        "name": "origin_device",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "user_permission",
    "key": null,
    "kind": null,
    "synced": false,
    "columns": [
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "permission",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "user_location",
    "key": null,
    "kind": null,
    "synced": false,
    "columns": [
      {
        "name": "user_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      }
    ]
  },
  {
    "name": "stock",
    "key": null,
    "kind": null,
    "synced": false,
    "columns": [
      {
        "name": "product_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "location_id",
        "type": "text",
        "notNull": true
      },
      {
        "name": "qty_milli",
        "type": "int",
        "notNull": true,
        "default": 0
      },
      {
        "name": "updated_at",
        "type": "int",
        "notNull": true
      }
    ]
  }
];

export const TABLE: Record<string, TableMeta> = Object.fromEntries(TABLES.map((t) => [t.name, t]));

/** Tablas que viajan en la sincronización, en orden de dependencias. */
export const SYNCED = TABLES.filter((t) => t.synced);
