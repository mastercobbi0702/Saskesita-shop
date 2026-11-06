export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      auditoria_pedidos: {
        Row: {
          accion: string
          actor_auth_uid: string | null
          creado_en: string
          datos_antes: Json | null
          datos_despues: Json | null
          id: number
          registro_id: string | null
          tabla: string
        }
        Insert: {
          accion: string
          actor_auth_uid?: string | null
          creado_en?: string
          datos_antes?: Json | null
          datos_despues?: Json | null
          id?: never
          registro_id?: string | null
          tabla: string
        }
        Update: {
          accion?: string
          actor_auth_uid?: string | null
          creado_en?: string
          datos_antes?: Json | null
          datos_despues?: Json | null
          id?: never
          registro_id?: string | null
          tabla?: string
        }
        Relationships: []
      }
      categorias: {
        Row: {
          activo: boolean
          creado_en: string
          icono: string | null
          id: string
          nombre: string
          orden: number
          slug: string
        }
        Insert: {
          activo?: boolean
          creado_en?: string
          icono?: string | null
          id?: string
          nombre: string
          orden?: number
          slug: string
        }
        Update: {
          activo?: boolean
          creado_en?: string
          icono?: string | null
          id?: string
          nombre?: string
          orden?: number
          slug?: string
        }
        Relationships: []
      }
      clientes: {
        Row: {
          auth_user_id: string | null
          creado_en: string
          email: string | null
          id: string
          nombre: string | null
          proveedor_login: string | null
          telefono: string | null
        }
        Insert: {
          auth_user_id?: string | null
          creado_en?: string
          email?: string | null
          id?: string
          nombre?: string | null
          proveedor_login?: string | null
          telefono?: string | null
        }
        Update: {
          auth_user_id?: string | null
          creado_en?: string
          email?: string | null
          id?: string
          nombre?: string | null
          proveedor_login?: string | null
          telefono?: string | null
        }
        Relationships: []
      }
      comprobantes: {
        Row: {
          archivo_url: string
          id: string
          pago_id: string
          subido_en: string
        }
        Insert: {
          archivo_url: string
          id?: string
          pago_id: string
          subido_en?: string
        }
        Update: {
          archivo_url?: string
          id?: string
          pago_id?: string
          subido_en?: string
        }
        Relationships: [
          {
            foreignKeyName: "comprobantes_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracion: {
        Row: {
          clave: string
          valor: Json
        }
        Insert: {
          clave: string
          valor: Json
        }
        Update: {
          clave?: string
          valor?: Json
        }
        Relationships: []
      }
      cuenta_puntos: {
        Row: {
          actualizado_en: string
          cliente_id: string
          puntos: number
        }
        Insert: {
          actualizado_en?: string
          cliente_id: string
          puntos?: number
        }
        Update: {
          actualizado_en?: string
          cliente_id?: string
          puntos?: number
        }
        Relationships: [
          {
            foreignKeyName: "cuenta_puntos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      cupones: {
        Row: {
          activo: boolean
          codigo: string
          creado_en: string
          expira_en: string | null
          id: string
          minimo_compra: number
          tipo: string | null
          usos_actuales: number
          usos_maximos: number | null
          valor: number | null
        }
        Insert: {
          activo?: boolean
          codigo: string
          creado_en?: string
          expira_en?: string | null
          id?: string
          minimo_compra?: number
          tipo?: string | null
          usos_actuales?: number
          usos_maximos?: number | null
          valor?: number | null
        }
        Update: {
          activo?: boolean
          codigo?: string
          creado_en?: string
          expira_en?: string | null
          id?: string
          minimo_compra?: number
          tipo?: string | null
          usos_actuales?: number
          usos_maximos?: number | null
          valor?: number | null
        }
        Relationships: []
      }
      direcciones: {
        Row: {
          calle: string
          ciudad: string
          cliente_id: string
          cp: string
          creado_en: string
          es_principal: boolean
          estado: string
          id: string
          nombre_destinatario: string
          telefono: string | null
        }
        Insert: {
          calle: string
          ciudad: string
          cliente_id: string
          cp: string
          creado_en?: string
          es_principal?: boolean
          estado: string
          id?: string
          nombre_destinatario: string
          telefono?: string | null
        }
        Update: {
          calle?: string
          ciudad?: string
          cliente_id?: string
          cp?: string
          creado_en?: string
          es_principal?: boolean
          estado?: string
          id?: string
          nombre_destinatario?: string
          telefono?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "direcciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      espera_restock: {
        Row: {
          avisado_en: string | null
          creado_en: string
          email: string
          id: string
          variante_id: string
        }
        Insert: {
          avisado_en?: string | null
          creado_en?: string
          email: string
          id?: string
          variante_id: string
        }
        Update: {
          avisado_en?: string | null
          creado_en?: string
          email?: string
          id?: string
          variante_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "espera_restock_variante_id_fkey"
            columns: ["variante_id"]
            isOneToOne: false
            referencedRelation: "variantes"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario: {
        Row: {
          actualizado_en: string
          stock_actual: number
          stock_reservado: number
          variante_id: string
        }
        Insert: {
          actualizado_en?: string
          stock_actual?: number
          stock_reservado?: number
          variante_id: string
        }
        Update: {
          actualizado_en?: string
          stock_actual?: number
          stock_reservado?: number
          variante_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventario_variante_id_fkey"
            columns: ["variante_id"]
            isOneToOne: true
            referencedRelation: "variantes"
            referencedColumns: ["id"]
          },
        ]
      }
      membresias: {
        Row: {
          activa: boolean
          cliente_id: string
          creado_en: string
          fin: string | null
          id: string
          inicio: string | null
          nivel: string | null
        }
        Insert: {
          activa?: boolean
          cliente_id: string
          creado_en?: string
          fin?: string | null
          id?: string
          inicio?: string | null
          nivel?: string | null
        }
        Update: {
          activa?: boolean
          cliente_id?: string
          creado_en?: string
          fin?: string | null
          id?: string
          inicio?: string | null
          nivel?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "membresias_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      movimientos_inventario: {
        Row: {
          creado_en: string
          delta: number
          id: string
          motivo: Database["public"]["Enums"]["motivo_movimiento"]
          nota: string | null
          pedido_id: string | null
          usuario_admin_id: string | null
          variante_id: string
        }
        Insert: {
          creado_en?: string
          delta: number
          id?: string
          motivo: Database["public"]["Enums"]["motivo_movimiento"]
          nota?: string | null
          pedido_id?: string | null
          usuario_admin_id?: string | null
          variante_id: string
        }
        Update: {
          creado_en?: string
          delta?: number
          id?: string
          motivo?: Database["public"]["Enums"]["motivo_movimiento"]
          nota?: string | null
          pedido_id?: string | null
          usuario_admin_id?: string | null
          variante_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "movimientos_inventario_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimientos_inventario_usuario_admin_id_fkey"
            columns: ["usuario_admin_id"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimientos_inventario_variante_id_fkey"
            columns: ["variante_id"]
            isOneToOne: false
            referencedRelation: "variantes"
            referencedColumns: ["id"]
          },
        ]
      }
      movimientos_puntos: {
        Row: {
          cliente_id: string
          creado_en: string
          delta: number
          id: string
          motivo: string | null
          pedido_id: string | null
        }
        Insert: {
          cliente_id: string
          creado_en?: string
          delta: number
          id?: string
          motivo?: string | null
          pedido_id?: string | null
        }
        Update: {
          cliente_id?: string
          creado_en?: string
          delta?: number
          id?: string
          motivo?: string | null
          pedido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "movimientos_puntos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimientos_puntos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      mp_eventos_webhook: {
        Row: {
          detalle: Json | null
          id: number
          payment_id: string | null
          procesado_ok: boolean
          recibido_en: string
          referencia: string | null
          resultado: string
          tipo: string | null
        }
        Insert: {
          detalle?: Json | null
          id?: never
          payment_id?: string | null
          procesado_ok?: boolean
          recibido_en?: string
          referencia?: string | null
          resultado: string
          tipo?: string | null
        }
        Update: {
          detalle?: Json | null
          id?: never
          payment_id?: string | null
          procesado_ok?: boolean
          recibido_en?: string
          referencia?: string | null
          resultado?: string
          tipo?: string | null
        }
        Relationships: []
      }
      pagos: {
        Row: {
          concepto: string
          creado_en: string
          estado: Database["public"]["Enums"]["estado_pago"]
          id: string
          monto: number
          mp_payment_id: string | null
          pedido_id: string
          referencia_externa: string | null
          tipo: Database["public"]["Enums"]["metodo_pago"]
        }
        Insert: {
          concepto?: string
          creado_en?: string
          estado?: Database["public"]["Enums"]["estado_pago"]
          id?: string
          monto: number
          mp_payment_id?: string | null
          pedido_id: string
          referencia_externa?: string | null
          tipo: Database["public"]["Enums"]["metodo_pago"]
        }
        Update: {
          concepto?: string
          creado_en?: string
          estado?: Database["public"]["Enums"]["estado_pago"]
          id?: string
          monto?: number
          mp_payment_id?: string | null
          pedido_id?: string
          referencia_externa?: string | null
          tipo?: Database["public"]["Enums"]["metodo_pago"]
        }
        Relationships: [
          {
            foreignKeyName: "pagos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      pedido_items: {
        Row: {
          anticipo_monto: number
          cantidad: number
          es_preventa: boolean
          id: string
          pedido_id: string
          precio_unitario: number
          producto_nombre: string
          saldo_monto: number
          variante_desc: string | null
          variante_id: string | null
        }
        Insert: {
          anticipo_monto?: number
          cantidad?: number
          es_preventa?: boolean
          id?: string
          pedido_id: string
          precio_unitario: number
          producto_nombre: string
          saldo_monto?: number
          variante_desc?: string | null
          variante_id?: string | null
        }
        Update: {
          anticipo_monto?: number
          cantidad?: number
          es_preventa?: boolean
          id?: string
          pedido_id?: string
          precio_unitario?: number
          producto_nombre?: string
          saldo_monto?: number
          variante_desc?: string | null
          variante_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pedido_items_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedido_items_variante_id_fkey"
            columns: ["variante_id"]
            isOneToOne: false
            referencedRelation: "variantes"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos: {
        Row: {
          cancelado_en: string | null
          cancelado_por: string | null
          cliente_id: string | null
          creado_en: string
          credito_devuelto: boolean
          cupon_id: string | null
          descuento: number
          direccion_envio: Json | null
          eliminado_en: string | null
          email: string
          envio_costo: number
          es_invitado: boolean
          estado: Database["public"]["Enums"]["estado_pedido"]
          guia_tracking: string | null
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion: string | null
          numero: string
          paqueteria: Database["public"]["Enums"]["paqueteria"] | null
          preventa_lista_en: string | null
          requiere_reembolso: boolean
          saldo_aplicado: number
          subtotal: number
          telefono: string | null
          total: number
        }
        Insert: {
          cancelado_en?: string | null
          cancelado_por?: string | null
          cliente_id?: string | null
          creado_en?: string
          credito_devuelto?: boolean
          cupon_id?: string | null
          descuento?: number
          direccion_envio?: Json | null
          eliminado_en?: string | null
          email: string
          envio_costo?: number
          es_invitado?: boolean
          estado?: Database["public"]["Enums"]["estado_pedido"]
          guia_tracking?: string | null
          id?: string
          metodo_pago?: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion?: string | null
          numero: string
          paqueteria?: Database["public"]["Enums"]["paqueteria"] | null
          preventa_lista_en?: string | null
          requiere_reembolso?: boolean
          saldo_aplicado?: number
          subtotal?: number
          telefono?: string | null
          total?: number
        }
        Update: {
          cancelado_en?: string | null
          cancelado_por?: string | null
          cliente_id?: string | null
          creado_en?: string
          credito_devuelto?: boolean
          cupon_id?: string | null
          descuento?: number
          direccion_envio?: Json | null
          eliminado_en?: string | null
          email?: string
          envio_costo?: number
          es_invitado?: boolean
          estado?: Database["public"]["Enums"]["estado_pedido"]
          guia_tracking?: string | null
          id?: string
          metodo_pago?: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion?: string | null
          numero?: string
          paqueteria?: Database["public"]["Enums"]["paqueteria"] | null
          preventa_lista_en?: string | null
          requiere_reembolso?: boolean
          saldo_aplicado?: number
          subtotal?: number
          telefono?: string | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_cupon_id_fkey"
            columns: ["cupon_id"]
            isOneToOne: false
            referencedRelation: "cupones"
            referencedColumns: ["id"]
          },
        ]
      }
      productos: {
        Row: {
          anticipo_pct: number | null
          atributos: Json
          categoria_id: string | null
          creado_en: string
          descripcion: string | null
          es_preventa: boolean
          estado: Database["public"]["Enums"]["estado_producto"]
          fecha_estimada_llegada: string | null
          id: string
          imagenes: string[]
          marca: string | null
          nombre: string
          precio_base: number
          slug: string
        }
        Insert: {
          anticipo_pct?: number | null
          atributos?: Json
          categoria_id?: string | null
          creado_en?: string
          descripcion?: string | null
          es_preventa?: boolean
          estado?: Database["public"]["Enums"]["estado_producto"]
          fecha_estimada_llegada?: string | null
          id?: string
          imagenes?: string[]
          marca?: string | null
          nombre: string
          precio_base?: number
          slug: string
        }
        Update: {
          anticipo_pct?: number | null
          atributos?: Json
          categoria_id?: string | null
          creado_en?: string
          descripcion?: string | null
          es_preventa?: boolean
          estado?: Database["public"]["Enums"]["estado_producto"]
          fecha_estimada_llegada?: string | null
          id?: string
          imagenes?: string[]
          marca?: string | null
          nombre?: string
          precio_base?: number
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "productos_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias"
            referencedColumns: ["id"]
          },
        ]
      }
      promociones: {
        Row: {
          activa: boolean
          config: Json | null
          creado_en: string
          fin: string | null
          id: string
          inicio: string | null
          nombre: string
        }
        Insert: {
          activa?: boolean
          config?: Json | null
          creado_en?: string
          fin?: string | null
          id?: string
          inicio?: string | null
          nombre: string
        }
        Update: {
          activa?: boolean
          config?: Json | null
          creado_en?: string
          fin?: string | null
          id?: string
          inicio?: string | null
          nombre?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          clave: string
          conteo: number
          ventana_inicio: string
        }
        Insert: {
          clave: string
          conteo?: number
          ventana_inicio: string
        }
        Update: {
          clave?: string
          conteo?: number
          ventana_inicio?: string
        }
        Relationships: []
      }
      reglas_descuento: {
        Row: {
          activa: boolean
          config: Json | null
          creado_en: string
          id: string
          nombre: string
        }
        Insert: {
          activa?: boolean
          config?: Json | null
          creado_en?: string
          id?: string
          nombre: string
        }
        Update: {
          activa?: boolean
          config?: Json | null
          creado_en?: string
          id?: string
          nombre?: string
        }
        Relationships: []
      }
      saldos_a_favor: {
        Row: {
          cliente_id: string
          creado_en: string
          estado: Database["public"]["Enums"]["estado_saldo"]
          expira_en: string | null
          id: string
          monto: number
          origen: Database["public"]["Enums"]["origen_saldo"]
          pedido_origen_id: string | null
        }
        Insert: {
          cliente_id: string
          creado_en?: string
          estado?: Database["public"]["Enums"]["estado_saldo"]
          expira_en?: string | null
          id?: string
          monto: number
          origen?: Database["public"]["Enums"]["origen_saldo"]
          pedido_origen_id?: string | null
        }
        Update: {
          cliente_id?: string
          creado_en?: string
          estado?: Database["public"]["Enums"]["estado_saldo"]
          expira_en?: string | null
          id?: string
          monto?: number
          origen?: Database["public"]["Enums"]["origen_saldo"]
          pedido_origen_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "saldos_a_favor_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saldos_a_favor_pedido_origen_id_fkey"
            columns: ["pedido_origen_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      suscriptores: {
        Row: {
          activo: boolean
          creado_en: string
          email: string
          id: string
        }
        Insert: {
          activo?: boolean
          creado_en?: string
          email: string
          id?: string
        }
        Update: {
          activo?: boolean
          creado_en?: string
          email?: string
          id?: string
        }
        Relationships: []
      }
      usuarios_admin: {
        Row: {
          activo: boolean
          auth_user_id: string | null
          creado_en: string
          email: string
          id: string
          nombre: string
          rol: Database["public"]["Enums"]["rol_admin"]
        }
        Insert: {
          activo?: boolean
          auth_user_id?: string | null
          creado_en?: string
          email: string
          id?: string
          nombre: string
          rol?: Database["public"]["Enums"]["rol_admin"]
        }
        Update: {
          activo?: boolean
          auth_user_id?: string | null
          creado_en?: string
          email?: string
          id?: string
          nombre?: string
          rol?: Database["public"]["Enums"]["rol_admin"]
        }
        Relationships: []
      }
      variantes: {
        Row: {
          activo: boolean
          color: string | null
          creado_en: string
          id: string
          precio_override: number | null
          producto_id: string
          sku: string | null
          talla: string | null
        }
        Insert: {
          activo?: boolean
          color?: string | null
          creado_en?: string
          id?: string
          precio_override?: number | null
          producto_id: string
          sku?: string | null
          talla?: string | null
        }
        Update: {
          activo?: boolean
          color?: string | null
          creado_en?: string
          id?: string
          precio_override?: number | null
          producto_id?: string
          sku?: string | null
          talla?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "variantes_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ajustar_inventario: {
        Args: {
          p_delta: number
          p_motivo?: string
          p_nota?: string
          p_variante_id: string
        }
        Returns: Json
      }
      cancelar_pedido: {
        Args: { p_motivo: string; p_pedido_id: string }
        Returns: Json
      }
      canjear_puntos: { Args: { p_puntos: number }; Returns: Json }
      confirmar_pago_externo: {
        Args: { p_numero: string; p_referencia?: string }
        Returns: Json
      }
      consumir_rate_limit: {
        Args: { p_clave: string; p_max: number; p_ventana_seg: number }
        Returns: boolean
      }
      crear_pago_saldo_preventa: {
        Args: { p_pedido_id: string }
        Returns: Json
      }
      crear_pedido: { Args: { payload: Json }; Returns: Json }
      demanda_en_espera: {
        Args: never
        Returns: {
          disponible: number
          en_espera: number
          producto: string
          producto_id: string
          sin_avisar: number
          variante_desc: string
          variante_id: string
        }[]
      }
      es_admin: { Args: never; Returns: boolean }
      es_administradora: { Args: never; Returns: boolean }
      liberar_reservas_vencidas: { Args: never; Returns: number }
      marcar_preventa_lista: { Args: { p_pedido_id: string }; Returns: Json }
      obtener_config_publica: { Args: never; Returns: Json }
      obtener_pedido_publico: {
        Args: { p_email: string; p_numero: string }
        Returns: Json
      }
      pagos_mp_sin_confirmar: {
        Args: never
        Returns: {
          estado_pedido: string
          monto: number
          mp_payment_id: string
          numero: string
          pago_creado_en: string
          pago_id: string
          pedido_id: string
          referencia_externa: string
        }[]
      }
      previsualizar_cupon: {
        Args: {
          p_codigo: string
          p_subtotal: number
          p_tiene_preventa: boolean
        }
        Returns: Json
      }
      productos_stock_bajo: {
        Args: { p_umbral?: number }
        Returns: {
          disponible: number
          producto: string
          variante: string
        }[]
      }
      registrar_pago_efectivo: { Args: { p_pedido_id: string }; Returns: Json }
      reponer_credito_pedido: {
        Args: { p_pedido_id: string }
        Returns: undefined
      }
      revertir_pago_externo: {
        Args: { p_numero: string; p_referencia?: string }
        Returns: Json
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      suscribir_boletin: { Args: { p_email: string }; Returns: string }
      suscribir_espera_restock: {
        Args: { p_email: string; p_variante_id: string }
        Returns: string
      }
      validar_pago: {
        Args: { aprobar: boolean; p_pago_id: string }
        Returns: Json
      }
      validar_pago_saldo: {
        Args: { aprobar: boolean; p_pago_id: string }
        Returns: Json
      }
      vencer_anticipos_preventa: { Args: never; Returns: number }
    }
    Enums: {
      estado_pago: "pendiente" | "aprobado" | "rechazado"
      estado_pedido:
        | "pendiente_pago"
        | "por_validar"
        | "pagado"
        | "preventa_anticipo"
        | "en_preparacion"
        | "enviado"
        | "en_reparto"
        | "entregado"
        | "cancelado"
      estado_producto: "borrador" | "activo" | "inactivo"
      estado_saldo: "disponible" | "usado" | "expirado"
      metodo_pago:
        | "mercadopago"
        | "spei_auto"
        | "transferencia_manual"
        | "contra_entrega"
      motivo_movimiento:
        | "venta_web"
        | "venta_bazar"
        | "reabasto"
        | "merma"
        | "ajuste"
      origen_saldo: "anticipo_no_liquidado" | "otro"
      paqueteria: "estafeta" | "fedex" | "correos"
      rol_admin: "administradora" | "auxiliar" | "almacen"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      estado_pago: ["pendiente", "aprobado", "rechazado"],
      estado_pedido: [
        "pendiente_pago",
        "por_validar",
        "pagado",
        "preventa_anticipo",
        "en_preparacion",
        "enviado",
        "en_reparto",
        "entregado",
        "cancelado",
      ],
      estado_producto: ["borrador", "activo", "inactivo"],
      estado_saldo: ["disponible", "usado", "expirado"],
      metodo_pago: [
        "mercadopago",
        "spei_auto",
        "transferencia_manual",
        "contra_entrega",
      ],
      motivo_movimiento: [
        "venta_web",
        "venta_bazar",
        "reabasto",
        "merma",
        "ajuste",
      ],
      origen_saldo: ["anticipo_no_liquidado", "otro"],
      paqueteria: ["estafeta", "fedex", "correos"],
      rol_admin: ["administradora", "auxiliar", "almacen"],
    },
  },
} as const

