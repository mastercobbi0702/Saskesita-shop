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
      avisame: {
        Row: {
          avisado_en: string | null
          baja_token: string
          creado_en: string
          email: string
          id: string
          producto_id: string | null
          tipo: string
          variante_id: string | null
        }
        Insert: {
          avisado_en?: string | null
          baja_token?: string
          creado_en?: string
          email: string
          id?: string
          producto_id?: string | null
          tipo: string
          variante_id?: string | null
        }
        Update: {
          avisado_en?: string | null
          baja_token?: string
          creado_en?: string
          email?: string
          id?: string
          producto_id?: string | null
          tipo?: string
          variante_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "avisame_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisame_variante_id_fkey"
            columns: ["variante_id"]
            isOneToOne: false
            referencedRelation: "variantes"
            referencedColumns: ["id"]
          },
        ]
      }
      avisos: {
        Row: {
          caduca_en: string
          clave_idem: string | null
          creado_en: string
          datos: Json
          descartado_en: string | null
          enviado_en: string | null
          enviar_desde: string
          id: number
          intentos: number
          para: string
          pedido_id: string | null
          rebotado_en: string | null
          render: Json | null
          tipo: string
          tomado_en: string | null
          ultimo_error: string | null
        }
        Insert: {
          caduca_en: string
          clave_idem?: string | null
          creado_en?: string
          datos?: Json
          descartado_en?: string | null
          enviado_en?: string | null
          enviar_desde?: string
          id?: never
          intentos?: number
          para: string
          pedido_id?: string | null
          rebotado_en?: string | null
          render?: Json | null
          tipo: string
          tomado_en?: string | null
          ultimo_error?: string | null
        }
        Update: {
          caduca_en?: string
          clave_idem?: string | null
          creado_en?: string
          datos?: Json
          descartado_en?: string | null
          enviado_en?: string | null
          enviar_desde?: string
          id?: never
          intentos?: number
          para?: string
          pedido_id?: string | null
          rebotado_en?: string | null
          render?: Json | null
          tipo?: string
          tomado_en?: string | null
          ultimo_error?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "avisos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "avisos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "avisos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "avisos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
        ]
      }
      avisos_disparos: {
        Row: {
          creado_en: string
          request_id: number
        }
        Insert: {
          creado_en?: string
          request_id: number
        }
        Update: {
          creado_en?: string
          request_id?: number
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
      codigos_acceso: {
        Row: {
          codigo_hash: string
          contexto_hash: string | null
          creado_en: string
          envio_fallido_en: string | null
          expira_en: string
          id: string
          intentos: number
          invalidado_en: string | null
          pedido_id: string
          proposito: string
          usado_en: string | null
        }
        Insert: {
          codigo_hash: string
          contexto_hash?: string | null
          creado_en?: string
          envio_fallido_en?: string | null
          expira_en: string
          id?: string
          intentos?: number
          invalidado_en?: string | null
          pedido_id: string
          proposito: string
          usado_en?: string | null
        }
        Update: {
          codigo_hash?: string
          contexto_hash?: string | null
          creado_en?: string
          envio_fallido_en?: string | null
          expira_en?: string
          id?: string
          intentos?: number
          invalidado_en?: string | null
          pedido_id?: string
          proposito?: string
          usado_en?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "codigos_acceso_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "codigos_acceso_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "codigos_acceso_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "codigos_acceso_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "codigos_acceso_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
        ]
      }
      compensacion_cuentas: {
        Row: {
          banco: string | null
          clabe: string | null
          clabe_ultimos4: string | null
          compensacion_id: string
          purgada_en: string | null
          titular: string | null
        }
        Insert: {
          banco?: string | null
          clabe?: string | null
          clabe_ultimos4?: string | null
          compensacion_id: string
          purgada_en?: string | null
          titular?: string | null
        }
        Update: {
          banco?: string | null
          clabe?: string | null
          clabe_ultimos4?: string | null
          compensacion_id?: string
          purgada_en?: string | null
          titular?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "compensacion_cuentas_compensacion_id_fkey"
            columns: ["compensacion_id"]
            isOneToOne: true
            referencedRelation: "compensaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      compensacion_renglones: {
        Row: {
          compensacion_id: string
          pedido_item_id: string
        }
        Insert: {
          compensacion_id: string
          pedido_item_id: string
        }
        Update: {
          compensacion_id?: string
          pedido_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "compensacion_renglones_compensacion_id_fkey"
            columns: ["compensacion_id"]
            isOneToOne: false
            referencedRelation: "compensaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensacion_renglones_pedido_item_id_fkey"
            columns: ["pedido_item_id"]
            isOneToOne: true
            referencedRelation: "pedido_items"
            referencedColumns: ["id"]
          },
        ]
      }
      compensaciones: {
        Row: {
          actualizado_en: string
          bonificacion_supuesto: string | null
          bono_pct: number
          causa: string
          constancia: Json | null
          creado_en: string
          creado_por: string | null
          descarte_motivo: string | null
          devolucion_id: string | null
          devuelta_en: string | null
          disponible_desde: string | null
          elegido_en: string | null
          elegido_por: string | null
          entregado_efectivo_en: string | null
          estado: string
          id: string
          medio_devolucion: string | null
          monto_base: number | null
          monto_bonificacion: number
          monto_credito: number | null
          monto_de_pago: number
          monto_de_saldo: number
          monto_transferir: number | null
          motivo_devolucion: string | null
          nota: string | null
          opcion_elegida: string | null
          opciones: string[]
          pago_id: string | null
          pedido_id: string
          pedido_item_ids: string[] | null
          propuesta_en: string | null
          punto_entrega: string | null
          reclamado_en: string | null
          referencia: string | null
          ruta_comprobante_transferencia: string | null
          saldo_id: string | null
          sin_caducidad: boolean
          transferido_en: string | null
          transferido_por: string | null
          transferir_antes_de: string | null
        }
        Insert: {
          actualizado_en?: string
          bonificacion_supuesto?: string | null
          bono_pct?: number
          causa: string
          constancia?: Json | null
          creado_en?: string
          creado_por?: string | null
          descarte_motivo?: string | null
          devolucion_id?: string | null
          devuelta_en?: string | null
          disponible_desde?: string | null
          elegido_en?: string | null
          elegido_por?: string | null
          entregado_efectivo_en?: string | null
          estado?: string
          id?: string
          medio_devolucion?: string | null
          monto_base?: number | null
          monto_bonificacion?: number
          monto_credito?: number | null
          monto_de_pago?: number
          monto_de_saldo?: number
          monto_transferir?: number | null
          motivo_devolucion?: string | null
          nota?: string | null
          opcion_elegida?: string | null
          opciones: string[]
          pago_id?: string | null
          pedido_id: string
          pedido_item_ids?: string[] | null
          propuesta_en?: string | null
          punto_entrega?: string | null
          reclamado_en?: string | null
          referencia?: string | null
          ruta_comprobante_transferencia?: string | null
          saldo_id?: string | null
          sin_caducidad?: boolean
          transferido_en?: string | null
          transferido_por?: string | null
          transferir_antes_de?: string | null
        }
        Update: {
          actualizado_en?: string
          bonificacion_supuesto?: string | null
          bono_pct?: number
          causa?: string
          constancia?: Json | null
          creado_en?: string
          creado_por?: string | null
          descarte_motivo?: string | null
          devolucion_id?: string | null
          devuelta_en?: string | null
          disponible_desde?: string | null
          elegido_en?: string | null
          elegido_por?: string | null
          entregado_efectivo_en?: string | null
          estado?: string
          id?: string
          medio_devolucion?: string | null
          monto_base?: number | null
          monto_bonificacion?: number
          monto_credito?: number | null
          monto_de_pago?: number
          monto_de_saldo?: number
          monto_transferir?: number | null
          motivo_devolucion?: string | null
          nota?: string | null
          opcion_elegida?: string | null
          opciones?: string[]
          pago_id?: string | null
          pedido_id?: string
          pedido_item_ids?: string[] | null
          propuesta_en?: string | null
          punto_entrega?: string | null
          reclamado_en?: string | null
          referencia?: string | null
          ruta_comprobante_transferencia?: string | null
          saldo_id?: string | null
          sin_caducidad?: boolean
          transferido_en?: string | null
          transferido_por?: string | null
          transferir_antes_de?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "compensaciones_devolucion_id_fkey"
            columns: ["devolucion_id"]
            isOneToOne: false
            referencedRelation: "devoluciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensaciones_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensaciones_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "compensaciones_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "compensaciones_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "compensaciones_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "compensaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compensaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "compensaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "compensaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "compensaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "compensaciones_saldo_id_fkey"
            columns: ["saldo_id"]
            isOneToOne: false
            referencedRelation: "saldos_a_favor"
            referencedColumns: ["id"]
          },
        ]
      }
      comprobantes: {
        Row: {
          acceso_id: string | null
          archivo_url: string | null
          estado_revision: string
          faltante: number | null
          id: string
          mime: string | null
          motivo_rechazo: string | null
          nota: string | null
          origen: string
          pago_id: string
          recibido: number | null
          revisado_en: string | null
          revisado_por: string | null
          ronda: number
          sha256: string | null
          subido_en: string
          subido_por: string | null
          tamano_bytes: number | null
          tipo_rechazo: string | null
        }
        Insert: {
          acceso_id?: string | null
          archivo_url?: string | null
          estado_revision?: string
          faltante?: number | null
          id?: string
          mime?: string | null
          motivo_rechazo?: string | null
          nota?: string | null
          origen?: string
          pago_id: string
          recibido?: number | null
          revisado_en?: string | null
          revisado_por?: string | null
          ronda?: number
          sha256?: string | null
          subido_en?: string
          subido_por?: string | null
          tamano_bytes?: number | null
          tipo_rechazo?: string | null
        }
        Update: {
          acceso_id?: string | null
          archivo_url?: string | null
          estado_revision?: string
          faltante?: number | null
          id?: string
          mime?: string | null
          motivo_rechazo?: string | null
          nota?: string | null
          origen?: string
          pago_id?: string
          recibido?: number | null
          revisado_en?: string | null
          revisado_por?: string | null
          ronda?: number
          sha256?: string | null
          subido_en?: string
          subido_por?: string | null
          tamano_bytes?: number | null
          tipo_rechazo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comprobantes_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprobantes_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "comprobantes_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "comprobantes_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "comprobantes_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "fk_comprobantes_acceso"
            columns: ["acceso_id"]
            isOneToOne: false
            referencedRelation: "pedido_accesos"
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
      conversaciones: {
        Row: {
          clienta_leyo_hasta: number
          clienta_sin_leer_desde: string | null
          cliente_id: string | null
          creada_en: string
          esperando_desde: string | null
          estado: string
          id: string
          pedido_id: string | null
          resuelta_en: string | null
          resuelta_por: string | null
          tienda_leyo_hasta: number
          tienda_sin_leer_desde: string | null
          ultimo_autor: string | null
          ultimo_mensaje_en: string | null
        }
        Insert: {
          clienta_leyo_hasta?: number
          clienta_sin_leer_desde?: string | null
          cliente_id?: string | null
          creada_en?: string
          esperando_desde?: string | null
          estado?: string
          id?: string
          pedido_id?: string | null
          resuelta_en?: string | null
          resuelta_por?: string | null
          tienda_leyo_hasta?: number
          tienda_sin_leer_desde?: string | null
          ultimo_autor?: string | null
          ultimo_mensaje_en?: string | null
        }
        Update: {
          clienta_leyo_hasta?: number
          clienta_sin_leer_desde?: string | null
          cliente_id?: string | null
          creada_en?: string
          esperando_desde?: string | null
          estado?: string
          id?: string
          pedido_id?: string | null
          resuelta_en?: string | null
          resuelta_por?: string | null
          tienda_leyo_hasta?: number
          tienda_sin_leer_desde?: string | null
          ultimo_autor?: string | null
          ultimo_mensaje_en?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversaciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_resuelta_por_fkey"
            columns: ["resuelta_por"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
            referencedColumns: ["id"]
          },
        ]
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
      devoluciones: {
        Row: {
          avisado_en: string
          compensacion_id: string | null
          creado_por: string | null
          descuento_dano: number | null
          descuento_motivo: string | null
          descuento_retenido_pago: number | null
          descuento_retenido_saldo: number | null
          enviado_en: string | null
          estado: string
          evidencias: string | null
          fotos_dano: string[] | null
          guia_regreso: string | null
          id: string
          medio_regreso: string | null
          mensaje_id: number | null
          motivo_rechazo: string | null
          nota: string | null
          origen_aviso: string
          pedido_id: string
          pedido_item_ids: string[] | null
          punto_entrega: string | null
          recibida_en: string | null
          reposicion_guia: string | null
          reposicion_paqueteria: Database["public"]["Enums"]["paqueteria"] | null
          reposicion_piezas: Json | null
          repuesta_en: string | null
          responder_antes_de: string | null
          solicitada_en: string
          tipo: string
        }
        Insert: {
          avisado_en: string
          compensacion_id?: string | null
          creado_por?: string | null
          descuento_dano?: number | null
          descuento_motivo?: string | null
          descuento_retenido_pago?: number | null
          descuento_retenido_saldo?: number | null
          enviado_en?: string | null
          estado?: string
          evidencias?: string | null
          fotos_dano?: string[] | null
          guia_regreso?: string | null
          id?: string
          medio_regreso?: string | null
          mensaje_id?: number | null
          motivo_rechazo?: string | null
          nota?: string | null
          origen_aviso: string
          pedido_id: string
          pedido_item_ids?: string[] | null
          punto_entrega?: string | null
          recibida_en?: string | null
          reposicion_guia?: string | null
          reposicion_paqueteria?: Database["public"]["Enums"]["paqueteria"] | null
          reposicion_piezas?: Json | null
          repuesta_en?: string | null
          responder_antes_de?: string | null
          solicitada_en?: string
          tipo: string
        }
        Update: {
          avisado_en?: string
          compensacion_id?: string | null
          creado_por?: string | null
          descuento_dano?: number | null
          descuento_motivo?: string | null
          descuento_retenido_pago?: number | null
          descuento_retenido_saldo?: number | null
          enviado_en?: string | null
          estado?: string
          evidencias?: string | null
          fotos_dano?: string[] | null
          guia_regreso?: string | null
          id?: string
          medio_regreso?: string | null
          mensaje_id?: number | null
          motivo_rechazo?: string | null
          nota?: string | null
          origen_aviso?: string
          pedido_id?: string
          pedido_item_ids?: string[] | null
          punto_entrega?: string | null
          recibida_en?: string | null
          reposicion_guia?: string | null
          reposicion_paqueteria?: Database["public"]["Enums"]["paqueteria"] | null
          reposicion_piezas?: Json | null
          repuesta_en?: string | null
          responder_antes_de?: string | null
          solicitada_en?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "devoluciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "devoluciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "devoluciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "devoluciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "fk_devoluciones_compensacion"
            columns: ["compensacion_id"]
            isOneToOne: false
            referencedRelation: "compensaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      dias_inhabiles: {
        Row: {
          creado_en: string
          creado_por: string | null
          fecha: string
          fijo: boolean
          motivo: string
        }
        Insert: {
          creado_en?: string
          creado_por?: string | null
          fecha: string
          fijo?: boolean
          motivo: string
        }
        Update: {
          creado_en?: string
          creado_por?: string | null
          fecha?: string
          fijo?: boolean
          motivo?: string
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
      fabricantes: {
        Row: {
          alias: string[]
          creado_en: string
          id: string
          nombre: string
          slug: string
        }
        Insert: {
          alias?: string[]
          creado_en?: string
          id?: string
          nombre: string
          slug: string
        }
        Update: {
          alias?: string[]
          creado_en?: string
          id?: string
          nombre?: string
          slug?: string
        }
        Relationships: []
      }
      franquicias: {
        Row: {
          activo: boolean
          alias: string[]
          creado_en: string
          en_portada: boolean
          id: string
          imagen: string | null
          nombre: string
          orden: number
          slug: string
        }
        Insert: {
          activo?: boolean
          alias?: string[]
          creado_en?: string
          en_portada?: boolean
          id?: string
          imagen?: string | null
          nombre: string
          orden?: number
          slug: string
        }
        Update: {
          activo?: boolean
          alias?: string[]
          creado_en?: string
          en_portada?: boolean
          id?: string
          imagen?: string | null
          nombre?: string
          orden?: number
          slug?: string
        }
        Relationships: []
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
      mensajes: {
        Row: {
          acceso_id: string | null
          autor: string
          conversacion_id: string
          creado_en: string
          id: number
          pedido_id: string | null
          personal_id: string | null
          texto: string
        }
        Insert: {
          acceso_id?: string | null
          autor: string
          conversacion_id: string
          creado_en?: string
          id?: never
          pedido_id?: string | null
          personal_id?: string | null
          texto: string
        }
        Update: {
          acceso_id?: string | null
          autor?: string
          conversacion_id?: string
          creado_en?: string
          id?: never
          pedido_id?: string | null
          personal_id?: string | null
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensajes_acceso_id_fkey"
            columns: ["acceso_id"]
            isOneToOne: false
            referencedRelation: "pedido_accesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_conversacion_id_fkey"
            columns: ["conversacion_id"]
            isOneToOne: false
            referencedRelation: "conversaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_personal_id_fkey"
            columns: ["personal_id"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
            referencedColumns: ["id"]
          },
        ]
      }
      mensajes_fotos: {
        Row: {
          conversacion_id: string
          id: string
          mensaje_id: number | null
          mime: string
          personal_id: string | null
          ruta: string
          sha256: string | null
          subida_en: string
          subida_por: string
          tamano_bytes: number
        }
        Insert: {
          conversacion_id: string
          id?: string
          mensaje_id?: number | null
          mime: string
          personal_id?: string | null
          ruta: string
          sha256?: string | null
          subida_en?: string
          subida_por: string
          tamano_bytes: number
        }
        Update: {
          conversacion_id?: string
          id?: string
          mensaje_id?: number | null
          mime?: string
          personal_id?: string | null
          ruta?: string
          sha256?: string | null
          subida_en?: string
          subida_por?: string
          tamano_bytes?: number
        }
        Relationships: [
          {
            foreignKeyName: "mensajes_fotos_conversacion_id_fkey"
            columns: ["conversacion_id"]
            isOneToOne: false
            referencedRelation: "conversaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_fotos_mensaje_id_fkey"
            columns: ["mensaje_id"]
            isOneToOne: false
            referencedRelation: "mensajes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_fotos_personal_id_fkey"
            columns: ["personal_id"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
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
            foreignKeyName: "movimientos_inventario_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "movimientos_inventario_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "movimientos_inventario_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "movimientos_inventario_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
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
          {
            foreignKeyName: "movimientos_puntos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "movimientos_puntos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "movimientos_puntos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "movimientos_puntos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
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
          cerrado_en: string | null
          cerrado_motivo: string | null
          clienta_escribio_en: string | null
          concepto: string
          creado_en: string
          estado: Database["public"]["Enums"]["estado_pago"]
          fecha_transferencia: string | null
          id: string
          monto: number
          monto_recibido: number | null
          mp_payment_id: string | null
          pedido_id: string
          recordatorio_en: string | null
          referencia_externa: string | null
          tipo: Database["public"]["Enums"]["metodo_pago"]
          vence_en: string | null
        }
        Insert: {
          cerrado_en?: string | null
          cerrado_motivo?: string | null
          clienta_escribio_en?: string | null
          concepto?: string
          creado_en?: string
          estado?: Database["public"]["Enums"]["estado_pago"]
          fecha_transferencia?: string | null
          id?: string
          monto: number
          monto_recibido?: number | null
          mp_payment_id?: string | null
          pedido_id: string
          recordatorio_en?: string | null
          referencia_externa?: string | null
          tipo: Database["public"]["Enums"]["metodo_pago"]
          vence_en?: string | null
        }
        Update: {
          cerrado_en?: string | null
          cerrado_motivo?: string | null
          clienta_escribio_en?: string | null
          concepto?: string
          creado_en?: string
          estado?: Database["public"]["Enums"]["estado_pago"]
          fecha_transferencia?: string | null
          id?: string
          monto?: number
          monto_recibido?: number | null
          mp_payment_id?: string | null
          pedido_id?: string
          recordatorio_en?: string | null
          referencia_externa?: string | null
          tipo?: Database["public"]["Enums"]["metodo_pago"]
          vence_en?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pagos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pagos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pagos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pagos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
        ]
      }
      pedido_accesos: {
        Row: {
          aviso_id: number | null
          creado_en: string
          expira_en: string
          id: string
          origen: string
          pedido_id: string
          revocado_en: string | null
          token_hash: string
          ultimo_uso_en: string | null
        }
        Insert: {
          aviso_id?: number | null
          creado_en?: string
          expira_en: string
          id?: string
          origen: string
          pedido_id: string
          revocado_en?: string | null
          token_hash: string
          ultimo_uso_en?: string | null
        }
        Update: {
          aviso_id?: number | null
          creado_en?: string
          expira_en?: string
          id?: string
          origen?: string
          pedido_id?: string
          revocado_en?: string | null
          token_hash?: string
          ultimo_uso_en?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pedido_accesos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedido_accesos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pedido_accesos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pedido_accesos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pedido_accesos_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
        ]
      }
      pedido_items: {
        Row: {
          anticipo_minimo: number | null
          anticipo_monto: number
          cancelacion_causa: string | null
          cancelado_en: string | null
          cantidad: number
          detalles_empaque: string | null
          es_preventa: boolean
          espera_elegida_en: string | null
          id: string
          llegada_prometida: string | null
          llegada_registrada_en: string | null
          pedido_id: string
          piezas_apartadas: number
          precio_unitario: number
          producto_nombre: string
          retraso_ofrecido_en: string | null
          saldo_monto: number
          saltado_en: string | null
          variante_desc: string | null
          variante_id: string | null
        }
        Insert: {
          anticipo_minimo?: number | null
          anticipo_monto?: number
          cancelacion_causa?: string | null
          cancelado_en?: string | null
          cantidad?: number
          detalles_empaque?: string | null
          es_preventa?: boolean
          espera_elegida_en?: string | null
          id?: string
          llegada_prometida?: string | null
          llegada_registrada_en?: string | null
          pedido_id: string
          piezas_apartadas?: number
          precio_unitario: number
          producto_nombre: string
          retraso_ofrecido_en?: string | null
          saldo_monto?: number
          saltado_en?: string | null
          variante_desc?: string | null
          variante_id?: string | null
        }
        Update: {
          anticipo_minimo?: number | null
          anticipo_monto?: number
          cancelacion_causa?: string | null
          cancelado_en?: string | null
          cantidad?: number
          detalles_empaque?: string | null
          es_preventa?: boolean
          espera_elegida_en?: string | null
          id?: string
          llegada_prometida?: string | null
          llegada_registrada_en?: string | null
          pedido_id?: string
          piezas_apartadas?: number
          precio_unitario?: number
          producto_nombre?: string
          retraso_ofrecido_en?: string | null
          saldo_monto?: number
          saltado_en?: string | null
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
            foreignKeyName: "pedido_items_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pedido_items_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pedido_items_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "pedido_items_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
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
          acepto_pena_preventa_en: string | null
          acepto_terminos_en: string | null
          cancelado_en: string | null
          cancelado_origen: string | null
          cancelado_por: string | null
          cliente_id: string | null
          creado_en: string
          credito_devuelto: boolean
          cupon_id: string | null
          descuento: number
          direccion_envio: Json | null
          eliminado_en: string | null
          email: string
          entregado_en: string | null
          envio_costo: number
          es_invitado: boolean
          estado: Database["public"]["Enums"]["estado_pedido"]
          existencia_entregada_en: string | null
          existencia_enviada_en: string | null
          existencia_lista_envio_en: string | null
          guia_existencia: string | null
          guia_tracking: string | null
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion: string | null
          numero: string
          paqueteria: Database["public"]["Enums"]["paqueteria"] | null
          pena_tope: string | null
          preventa_lista_en: string | null
          regla_no_liquidada: string | null
          regreso_pendiente_desde: string | null
          requiere_reembolso: boolean
          saldo_aplicado: number
          subtotal: number
          telefono: string | null
          total: number
          version_terminos: string | null
        }
        Insert: {
          acepto_pena_preventa_en?: string | null
          acepto_terminos_en?: string | null
          cancelado_en?: string | null
          cancelado_origen?: string | null
          cancelado_por?: string | null
          cliente_id?: string | null
          creado_en?: string
          credito_devuelto?: boolean
          cupon_id?: string | null
          descuento?: number
          direccion_envio?: Json | null
          eliminado_en?: string | null
          email: string
          entregado_en?: string | null
          envio_costo?: number
          es_invitado?: boolean
          estado?: Database["public"]["Enums"]["estado_pedido"]
          existencia_entregada_en?: string | null
          existencia_enviada_en?: string | null
          existencia_lista_envio_en?: string | null
          guia_existencia?: string | null
          guia_tracking?: string | null
          id?: string
          metodo_pago?: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion?: string | null
          numero: string
          paqueteria?: Database["public"]["Enums"]["paqueteria"] | null
          pena_tope?: string | null
          preventa_lista_en?: string | null
          regla_no_liquidada?: string | null
          regreso_pendiente_desde?: string | null
          requiere_reembolso?: boolean
          saldo_aplicado?: number
          subtotal?: number
          telefono?: string | null
          total?: number
          version_terminos?: string | null
        }
        Update: {
          acepto_pena_preventa_en?: string | null
          acepto_terminos_en?: string | null
          cancelado_en?: string | null
          cancelado_origen?: string | null
          cancelado_por?: string | null
          cliente_id?: string | null
          creado_en?: string
          credito_devuelto?: boolean
          cupon_id?: string | null
          descuento?: number
          direccion_envio?: Json | null
          eliminado_en?: string | null
          email?: string
          entregado_en?: string | null
          envio_costo?: number
          es_invitado?: boolean
          estado?: Database["public"]["Enums"]["estado_pedido"]
          existencia_entregada_en?: string | null
          existencia_enviada_en?: string | null
          existencia_lista_envio_en?: string | null
          guia_existencia?: string | null
          guia_tracking?: string | null
          id?: string
          metodo_pago?: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion?: string | null
          numero?: string
          paqueteria?: Database["public"]["Enums"]["paqueteria"] | null
          pena_tope?: string | null
          preventa_lista_en?: string | null
          regla_no_liquidada?: string | null
          regreso_pendiente_desde?: string | null
          requiere_reembolso?: boolean
          saldo_aplicado?: number
          subtotal?: number
          telefono?: string | null
          total?: number
          version_terminos?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_pedidos_version_terminos"
            columns: ["version_terminos"]
            isOneToOne: false
            referencedRelation: "terminos_versiones"
            referencedColumns: ["version"]
          },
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
      procesos_incidencias: {
        Row: {
          creado_en: string
          error: string | null
          id: number
          pedido_id: string | null
          proceso: string
        }
        Insert: {
          creado_en?: string
          error?: string | null
          id?: never
          pedido_id?: string | null
          proceso: string
        }
        Update: {
          creado_en?: string
          error?: string | null
          id?: never
          pedido_id?: string | null
          proceso?: string
        }
        Relationships: [
          {
            foreignKeyName: "procesos_incidencias_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procesos_incidencias_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "procesos_incidencias_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "procesos_incidencias_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "procesos_incidencias_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
        ]
      }
      productos: {
        Row: {
          altura_cm: number | null
          anticipo_minimo_monto: number | null
          anticipo_pct: number | null
          atributos: Json
          busqueda: string | null
          categoria_id: string | null
          creado_en: string
          descripcion: string | null
          destacado_portada: boolean
          es_preventa: boolean
          escala: string | null
          estado: Database["public"]["Enums"]["estado_producto"]
          fabricante_id: string | null
          fecha_estimada_llegada: string | null
          franquicia_id: string | null
          id: string
          imagenes: string[]
          marca: string | null
          material: string | null
          nombre: string
          pais_origen: string | null
          precio_base: number
          preventa_cancelada_en: string | null
          preventa_cierre_en: string | null
          preventa_cupo: number | null
          preventa_limite_por_persona: number | null
          slug: string
        }
        Insert: {
          altura_cm?: number | null
          anticipo_minimo_monto?: number | null
          anticipo_pct?: number | null
          atributos?: Json
          busqueda?: string | null
          categoria_id?: string | null
          creado_en?: string
          descripcion?: string | null
          destacado_portada?: boolean
          es_preventa?: boolean
          escala?: string | null
          estado?: Database["public"]["Enums"]["estado_producto"]
          fabricante_id?: string | null
          fecha_estimada_llegada?: string | null
          franquicia_id?: string | null
          id?: string
          imagenes?: string[]
          marca?: string | null
          material?: string | null
          nombre: string
          pais_origen?: string | null
          precio_base?: number
          preventa_cancelada_en?: string | null
          preventa_cierre_en?: string | null
          preventa_cupo?: number | null
          preventa_limite_por_persona?: number | null
          slug: string
        }
        Update: {
          altura_cm?: number | null
          anticipo_minimo_monto?: number | null
          anticipo_pct?: number | null
          atributos?: Json
          busqueda?: string | null
          categoria_id?: string | null
          creado_en?: string
          descripcion?: string | null
          destacado_portada?: boolean
          es_preventa?: boolean
          escala?: string | null
          estado?: Database["public"]["Enums"]["estado_producto"]
          fabricante_id?: string | null
          fecha_estimada_llegada?: string | null
          franquicia_id?: string | null
          id?: string
          imagenes?: string[]
          marca?: string | null
          material?: string | null
          nombre?: string
          pais_origen?: string | null
          precio_base?: number
          preventa_cancelada_en?: string | null
          preventa_cierre_en?: string | null
          preventa_cupo?: number | null
          preventa_limite_por_persona?: number | null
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
          {
            foreignKeyName: "productos_fabricante_id_fkey"
            columns: ["fabricante_id"]
            isOneToOne: false
            referencedRelation: "fabricantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "productos_franquicia_id_fkey"
            columns: ["franquicia_id"]
            isOneToOne: false
            referencedRelation: "franquicias"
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
          monto_original: number | null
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
          monto_original?: number | null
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
          monto_original?: number | null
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
          {
            foreignKeyName: "saldos_a_favor_pedido_origen_id_fkey"
            columns: ["pedido_origen_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "saldos_a_favor_pedido_origen_id_fkey"
            columns: ["pedido_origen_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "saldos_a_favor_pedido_origen_id_fkey"
            columns: ["pedido_origen_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "saldos_a_favor_pedido_origen_id_fkey"
            columns: ["pedido_origen_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
        ]
      }
      suscriptores: {
        Row: {
          activo: boolean
          baja_token: string
          creado_en: string
          email: string
          id: string
        }
        Insert: {
          activo?: boolean
          baja_token?: string
          creado_en?: string
          email: string
          id?: string
        }
        Update: {
          activo?: boolean
          baja_token?: string
          creado_en?: string
          email?: string
          id?: string
        }
        Relationships: []
      }
      terminos_versiones: {
        Row: {
          incluye_pena_l2: boolean
          publicado_en: string
          publicado_por: string | null
          sha256: string
          texto: string
          version: string
        }
        Insert: {
          incluye_pena_l2: boolean
          publicado_en?: string
          publicado_por?: string | null
          sha256: string
          texto: string
          version: string
        }
        Update: {
          incluye_pena_l2?: boolean
          publicado_en?: string
          publicado_por?: string | null
          sha256?: string
          texto?: string
          version?: string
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
          detalles_empaque: string | null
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
          detalles_empaque?: string | null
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
          detalles_empaque?: string | null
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
      v_pagos_esperando: {
        Row: {
          clienta_escribio_en: string | null
          concepto: string | null
          destinatario: string | null
          email: string | null
          es_invitado: boolean | null
          esperando_aviso: boolean | null
          metodo_pago: Database["public"]["Enums"]["metodo_pago"] | null
          monto: number | null
          numero: string | null
          pago_id: string | null
          pedido_estado: Database["public"]["Enums"]["estado_pedido"] | null
          pedido_id: string | null
          recordatorio_en: string | null
          rondas_rechazadas: number | null
          sin_subida: boolean | null
          telefono: string | null
          tipo: Database["public"]["Enums"]["metodo_pago"] | null
          total: number | null
          ultimo_rechazo: string | null
          vence_en: string | null
        }
        Relationships: []
      }
      v_pagos_tardios: {
        Row: {
          adjunto_panel: boolean | null
          antiguedad: string | null
          cancelado_en: string | null
          cancelado_origen: string | null
          cerrado_en: string | null
          comprobantes: Json | null
          concepto: string | null
          destinatario: string | null
          email: string | null
          es_invitado: boolean | null
          fuera_de_ventana: boolean | null
          la_clienta_cancelo: boolean | null
          mismo_sha_otro_pedido: boolean | null
          monto: number | null
          motivo_cancelacion: string | null
          numero: string | null
          pago_id: string | null
          pedido_estado: Database["public"]["Enums"]["estado_pedido"] | null
          pedido_id: string | null
          ronda: number | null
          ronda_desde: string | null
          rondas_rechazadas: number | null
          telefono: string | null
          total: number | null
          vence_en: string | null
        }
        Relationships: []
      }
      v_revisiones_por_revisar: {
        Row: {
          adjunto_panel: boolean | null
          antiguedad: string | null
          cancelado_en: string | null
          cancelado_origen: string | null
          cerrado_en: string | null
          comprobantes: Json | null
          concepto: string | null
          destinatario: string | null
          email: string | null
          es_invitado: boolean | null
          mismo_sha_otro_pedido: boolean | null
          monto: number | null
          motivo_cancelacion: string | null
          numero: string | null
          pago_id: string | null
          pedido_estado: Database["public"]["Enums"]["estado_pedido"] | null
          pedido_id: string | null
          ronda: number | null
          ronda_desde: string | null
          rondas_rechazadas: number | null
          telefono: string | null
          total: number | null
          vence_en: string | null
        }
        Relationships: []
      }
      v_rondas_abiertas: {
        Row: {
          adjunto_panel: boolean | null
          antiguedad: string | null
          cancelado_en: string | null
          cancelado_origen: string | null
          cerrado_en: string | null
          comprobantes: Json | null
          concepto: string | null
          destinatario: string | null
          email: string | null
          es_invitado: boolean | null
          mismo_sha_otro_pedido: boolean | null
          monto: number | null
          motivo_cancelacion: string | null
          numero: string | null
          pago_id: string | null
          pedido_estado: Database["public"]["Enums"]["estado_pedido"] | null
          pedido_id: string | null
          ronda: number | null
          ronda_desde: string | null
          rondas_rechazadas: number | null
          telefono: string | null
          total: number | null
          vence_en: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      _acceso_pedido: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: {
          acceso_id: string
          pedido_id: string
          por_sesion: boolean
        }[]
      }
      _apartadas_preventa: {
        Args: { p_email?: string; p_producto_id: string; p_telefono?: string }
        Returns: number
      }
      _apartar_preventas: {
        Args: { p_email: string; p_items: Json; p_telefono: string }
        Returns: undefined
      }
      _aplicar_eleccion: {
        Args: {
          p_banco: string
          p_clabe: string
          p_comp_id: string
          p_disponible_desde: string
          p_elegido_por: string
          p_opcion: string
          p_titular: string
        }
        Returns: Json
      }
      _aprobar_pago_sin_monto: {
        Args: { p_pago_id: string }
        Returns: undefined
      }
      _aprobar_saldo_preventa: { Args: { p_pago_id: string }; Returns: Json }
      _avisame_comprable: {
        Args: { p_a: Database["public"]["Tables"]["avisame"]["Row"] }
        Returns: boolean
      }
      _avisame_encolar: { Args: { p_avisame_id: string }; Returns: number }
      _aviso_seguridad: {
        Args: { p_datos?: Json; p_pedido_id: string; p_tipo: string }
        Returns: number
      }
      _bloquear_pedido: {
        Args: { p_pedido_id: string }
        Returns: {
          acepto_pena_preventa_en: string | null
          acepto_terminos_en: string | null
          cancelado_en: string | null
          cancelado_origen: string | null
          cancelado_por: string | null
          cliente_id: string | null
          creado_en: string
          credito_devuelto: boolean
          cupon_id: string | null
          descuento: number
          direccion_envio: Json | null
          eliminado_en: string | null
          email: string
          entregado_en: string | null
          envio_costo: number
          es_invitado: boolean
          estado: Database["public"]["Enums"]["estado_pedido"]
          existencia_entregada_en: string | null
          existencia_enviada_en: string | null
          existencia_lista_envio_en: string | null
          guia_existencia: string | null
          guia_tracking: string | null
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"] | null
          motivo_cancelacion: string | null
          numero: string
          paqueteria: Database["public"]["Enums"]["paqueteria"] | null
          pena_tope: string | null
          preventa_lista_en: string | null
          regla_no_liquidada: string | null
          regreso_pendiente_desde: string | null
          requiere_reembolso: boolean
          saldo_aplicado: number
          subtotal: number
          telefono: string | null
          total: number
          version_terminos: string | null
        }
        SetofOptions: {
          from: "*"
          to: "pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _bolsa: {
        Args: { p_pedido_id: string }
        Returns: {
          bp: number
          bs: number
          kp: number
          ks: number
          r: number
          s: number
          sr: number
        }[]
      }
      _bolsa_caida: {
        Args: { p_pedido_id: string }
        Returns: {
          bp: number
          bs: number
          ks: number
          r: number
          rs: number
        }[]
      }
      _caida_total: {
        Args: { p_motivo: string; p_origen: string; p_pedido_id: string }
        Returns: undefined
      }
      _cancelacion_clienta: {
        Args: {
          p_avisado_en: string
          p_constancia: Json
          p_item_ids: string[]
          p_pedido_id: string
        }
        Returns: Json
      }
      _cancelacion_clienta_parcial: {
        Args: { p_item_ids: string[]; p_pedido_id: string }
        Returns: Json
      }
      _cancelacion_ya_hecha: {
        Args: { p_item_ids: string[]; p_pedido_id: string }
        Returns: Json
      }
      _cancelar_pedido_interno: {
        Args: { p_motivo: string; p_origen: string; p_pedido_id: string }
        Returns: undefined
      }
      _cancelar_renglones_preventa: {
        Args: {
          p_causa: string
          p_item_ids: string[]
          p_motivo: string
          p_pedido_id: string
        }
        Returns: Json
      }
      _canjear_codigo_pedido: {
        Args: {
          p_codigo: string
          p_contexto_hash: string
          p_pedido_id: string
          p_proposito: string
        }
        Returns: string
      }
      _cerrar_envio_extra: { Args: { p_pedido_id: string }; Returns: string[] }
      _chat_conversacion_clienta: {
        Args: {
          p_auth_uid: string
          p_crear: boolean
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      _chat_crear_conversacion: {
        Args: { p_cliente_id: string; p_pedido_id: string }
        Returns: string
      }
      _chat_fotos_vivas: {
        Args: { p_conversacion_id: string }
        Returns: number
      }
      _chat_registrar_mensaje: {
        Args: {
          p_acceso_id: string
          p_autor: string
          p_conversacion_id: string
          p_fotos: string[]
          p_pedido_id: string
          p_personal_id: string
          p_texto: string
          p_visto_hasta: number
        }
        Returns: Json
      }
      _chat_sin_leer_desde: {
        Args: {
          p_autor: string
          p_conversacion_id: string
          p_leido_hasta: number
        }
        Returns: string
      }
      _chat_texto: { Args: { p_texto: string }; Returns: string }
      _clabe_valida: { Args: { p_clabe: string }; Returns: boolean }
      _comprobante_propio: {
        Args: {
          p_acceso_id: string
          p_auth_uid: string
          p_comprobante_id: string
          p_por_sesion: boolean
        }
        Returns: boolean
      }
      _config: { Args: { p_clave: string }; Returns: Json }
      _constancia_chat: {
        Args: { p_origen: string; p_pedido_id: string }
        Returns: Record<string, unknown>
      }
      _consumir_codigo: {
        Args: {
          p_codigo: string
          p_contexto_hash?: string
          p_pedido_id: string
          p_proposito: string
        }
        Returns: string
      }
      _contexto_eleccion: {
        Args: { p_clabe: string; p_comp_id: string; p_opcion: string }
        Returns: string
      }
      _crear_cargo_envio_extra: { Args: { p_pedido_id: string }; Returns: Json }
      _crear_compensacion: {
        Args: {
          p_causa: string
          p_estado?: string
          p_item_ids?: string[]
          p_monto_de_pago: number
          p_monto_de_saldo: number
          p_nota?: string
          p_opciones: string[]
          p_pago_id?: string
          p_pedido_id: string
        }
        Returns: string
      }
      _credito_de: { Args: { p_comp_id: string }; Returns: number }
      _cuota_subidas: { Args: never; Returns: Json }
      _descuadre_reservas: {
        Args: { p_variantes?: string[] }
        Returns: {
          esperado: number
          reservado: number
          variante_id: string
        }[]
      }
      _devolver_hasta: { Args: { p_entregado_en: string }; Returns: string }
      _disparar_avisame_preventa: {
        Args: { p_producto_id: string }
        Returns: number
      }
      _eleccion_ya_hecha: {
        Args: { p_clabe: string; p_comp_id: string; p_opcion: string }
        Returns: Json
      }
      _emitir_acceso: {
        Args: { p_origen: string; p_pedido_id: string }
        Returns: string
      }
      _emitir_codigo: {
        Args: {
          p_contexto_hash?: string
          p_pedido_id: string
          p_proposito: string
        }
        Returns: Json
      }
      _emitir_codigo_pedido: {
        Args: {
          p_contexto_hash: string
          p_pedido_id: string
          p_proposito: string
        }
        Returns: Json
      }
      _emitir_credito: { Args: { p_compensacion_id: string }; Returns: string }
      _encolar_aviso: {
        Args: {
          p_caduca_en: string
          p_clave_idem: string
          p_datos: Json
          p_enviar_desde?: string
          p_para: string
          p_pedido_id: string
          p_tipo: string
        }
        Returns: number
      }
      _enmascarar_correo: { Args: { p_email: string }; Returns: string }
      _enviados_sin_entregar: {
        Args: never
        Returns: {
          enviado_en: string
          numero: string
          pedido_id: string
          telefono: string
        }[]
      }
      _fila_preventa: {
        Args: { p_con_saltadas?: boolean; p_variante_id: string }
        Returns: string[]
      }
      _fin_de_dia: { Args: { p_t: string }; Returns: string }
      _fin_de_mes: { Args: { p_d: string }; Returns: string }
      _hash: { Args: { p_texto: string }; Returns: string }
      _informe_0036: {
        Args: { p_relleno?: Json }
        Returns: {
          chequeo: string
          orden: number
          valor: string
        }[]
      }
      _mas_dias_habiles: {
        Args: { p_desde: string; p_n: number; p_solo_fijos?: boolean }
        Returns: string
      }
      _mensajes_constancia: {
        Args: { p_pedido_id: string }
        Returns: {
          acceso_id: string | null
          autor: string
          conversacion_id: string
          creado_en: string
          id: number
          pedido_id: string | null
          personal_id: string | null
          texto: string
        }[]
        SetofOptions: {
          from: "*"
          to: "mensajes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      _mi_pedido_cancelacion: { Args: { p_pedido_id: string }; Returns: Json }
      _mi_pedido_compensaciones: {
        Args: { p_pedido_id: string; p_por_sesion: boolean }
        Returns: Json
      }
      _mi_pedido_mixto: { Args: { p_pedido_id: string }; Returns: Json }
      _nuevo_token: { Args: never; Returns: string }
      _ofertas_retraso_sin_efecto: {
        Args: { p_item_ids: string[]; p_motivo?: string }
        Returns: number
      }
      _opciones_devolucion: { Args: { p_pedido_id: string }; Returns: string[] }
      _pago_subible: {
        Args: { p_pedido_id: string }
        Returns: {
          motivo: string
          pago_id: string
        }[]
      }
      _pago_vigente: { Args: { p_pedido_id: string }; Returns: string }
      _paso_lista: { Args: { p_pedido_id: string }; Returns: undefined }
      _pedido_por_numero: { Args: { p_numero: string }; Returns: string }
      _pena_preventa: {
        Args: { p_pago_id: string; p_pedido_id: string }
        Returns: Json
      }
      _plazo: { Args: { p_clave: string }; Returns: number }
      _premisa_aviso: {
        Args: { p_aviso: Database["public"]["Tables"]["avisos"]["Row"] }
        Returns: boolean
      }
      _premisa_aviso_pedido: {
        Args: { p_aviso: Database["public"]["Tables"]["avisos"]["Row"] }
        Returns: boolean
      }
      _proveedor_completo: { Args: { p_valor: Json }; Returns: boolean }
      _registrar_llegada: {
        Args: { p_item_ids: string[]; p_pedido_id: string }
        Returns: Json
      }
      _regla_no_liquidada_efectiva: {
        Args: { p_pedido_id: string }
        Returns: string
      }
      _relleno_0036: { Args: { p_pedidos?: string[] }; Returns: Json }
      _render_aviso: {
        Args: { p_aviso: Database["public"]["Tables"]["avisos"]["Row"] }
        Returns: Json
      }
      _render_aviso_pedido: {
        Args: { p_aviso: Database["public"]["Tables"]["avisos"]["Row"] }
        Returns: Json
      }
      _repartir_sin_esperar: {
        Args: { p_variante_id: string }
        Returns: undefined
      }
      _revertir_pena_preventa: {
        Args: { p_fecha_transferencia: string; p_pago_id: string }
        Returns: Json
      }
      _solo_servidor: { Args: never; Returns: undefined }
      _soltar_apartados: { Args: { p_item_ids: string[] }; Returns: undefined }
      _tarifa_envio: {
        Args: {
          p_paqueteria: Database["public"]["Enums"]["paqueteria"]
          p_piezas: number
        }
        Returns: number
      }
      _validar_eleccion: {
        Args: { p_clabe: string; p_comp_id: string; p_opcion: string }
        Returns: string
      }
      _vence_contra_entrega: { Args: { p_t: string }; Returns: string }
      _vencer_preventa: {
        Args: { p_pago_id: string; p_pedido_id: string }
        Returns: string
      }
      abrir_acceso: { Args: { p_token: string }; Returns: Json }
      abrir_conversacion_panel: {
        Args: { p_cliente_id: string; p_pedido_id: string }
        Returns: string
      }
      adjuntar_comprobante_panel: {
        Args: {
          p_fecha_transferencia: string
          p_nota: string
          p_pago_id: string
          p_ruta: string
          p_sha256: string
        }
        Returns: Json
      }
      agregar_dia_inhabil: {
        Args: { p_fecha: string; p_motivo: string }
        Returns: undefined
      }
      ajustar_inventario: {
        Args: {
          p_delta: number
          p_motivo?: string
          p_nota?: string
          p_variante_id: string
        }
        Returns: Json
      }
      alertas_panel: { Args: never; Returns: Json }
      anunciar_enlaces_pedidos_abiertos: {
        Args: { p_desde: string }
        Returns: number
      }
      aprobar_revision: {
        Args: {
          p_comprobante_ids: string[]
          p_fecha_transferencia?: string
          p_modo?: string
          p_monto_recibido: number
          p_pago_id: string
          p_referencia: string
        }
        Returns: Json
      }
      autorizar_foto_clienta: {
        Args: {
          p_auth_uid: string
          p_mime: string
          p_numero: string
          p_tamano: number
          p_token: string
        }
        Returns: Json
      }
      autorizar_foto_panel: {
        Args: { p_conversacion_id: string; p_mime: string; p_tamano: number }
        Returns: string
      }
      autorizar_subida_comprobante: {
        Args: {
          p_auth_uid: string
          p_mime: string
          p_modo: string
          p_numero: string
          p_reemplaza_id?: string
          p_tamano: number
          p_token: string
        }
        Returns: Json
      }
      baja_avisame: { Args: { p_token: string }; Returns: boolean }
      baja_boletin: { Args: { p_token: string }; Returns: boolean }
      bandeja_mensajes_panel: {
        Args: { p_filtro?: string; p_pagina?: number; p_q?: string }
        Returns: Json
      }
      buscar_catalogo: { Args: { p_filtros: Json }; Returns: Json }
      buscar_clientas_panel: {
        Args: { p_limite?: number; p_q: string }
        Returns: {
          creado_en: string
          email: string
          id: string
          nombre: string
          pedidos: number
          telefono: string
        }[]
      }
      buscar_pedidos_panel: {
        Args: { p_limite?: number; p_q: string }
        Returns: {
          creado_en: string
          email: string
          estado: Database["public"]["Enums"]["estado_pedido"]
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"]
          nombre_destinatario: string
          numero: string
          telefono: string
          total: number
        }[]
      }
      cambiar_fecha_estimada: {
        Args: { p_fecha: string; p_nota?: string; p_producto_id: string }
        Returns: Json
      }
      cancelar_compensacion: {
        Args: { p_id: string; p_nota: string }
        Returns: Json
      }
      cancelar_pedido: {
        Args: { p_motivo: string; p_pedido_id: string }
        Returns: Json
      }
      cancelar_pedido_panel: {
        Args: {
          p_constancia?: Json
          p_destino?: string
          p_motivo: string
          p_nota_interna?: string
          p_pedido_id: string
        }
        Returns: Json
      }
      cancelar_por_clienta: {
        Args: {
          p_auth_uid: string
          p_codigo: string
          p_item_ids?: string[]
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      cancelar_por_clienta_panel: {
        Args: {
          p_avisado_en: string
          p_item_ids?: string[]
          p_nota: string
          p_origen: string
          p_pedido_id: string
          p_telefono_coincide: boolean
        }
        Returns: Json
      }
      cancelar_preventa_producto: {
        Args: { p_nota: string; p_producto_id: string }
        Returns: Json
      }
      cancelar_preventa_renglones: {
        Args: {
          p_causa: string
          p_item_ids: string[]
          p_motivo: string
          p_pedido_id: string
        }
        Returns: Json
      }
      cancelar_solo_preventa_panel: {
        Args: {
          p_avisado_en: string
          p_fecha_transferencia?: string
          p_monto_recibido?: number
          p_nota: string
          p_origen: string
          p_pedido_id: string
          p_referencia?: string
          p_telefono_coincide: boolean
        }
        Returns: Json
      }
      canjear_codigo: {
        Args: { p_codigo: string; p_numero: string }
        Returns: Json
      }
      canjear_puntos: { Args: { p_puntos: number }; Returns: Json }
      cerrar_revision_sin_aviso: {
        Args: { p_motivo: string; p_nota: string; p_pago_id: string }
        Returns: Json
      }
      confirmar_ofertas_retraso: { Args: { p_ids: string[] }; Returns: number }
      confirmar_pago_externo: {
        Args: { p_numero: string; p_referencia?: string }
        Returns: Json
      }
      confirmar_recibido: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: Json
      }
      consumir_rate_limit: {
        Args: { p_clave: string; p_max: number; p_ventana_seg: number }
        Returns: boolean
      }
      contexto_subida: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: Json
      }
      conversacion_panel: {
        Args: { p_antes_id?: number; p_desde_id?: number; p_id: string }
        Returns: Json
      }
      corregir_correo_pedido: {
        Args: { p_email: string; p_motivo: string; p_pedido_id: string }
        Returns: Json
      }
      corregir_envio_pedido: {
        Args: { p_datos: Json; p_motivo: string; p_pedido_id: string }
        Returns: Json
      }
      crear_pago_saldo_preventa: {
        Args: { p_pedido_id: string }
        Returns: Json
      }
      crear_pedido: { Args: { payload: Json }; Returns: Json }
      dar_plazo_nuevo_preventa: {
        Args: { p_causa: string; p_nota: string; p_pedido_id: string }
        Returns: Json
      }
      demanda_avisame: {
        Args: never
        Returns: {
          disponible: number
          en_espera: number
          objetivo_id: string
          producto: string
          sin_avisar: number
          tipo: string
          variante_desc: string
        }[]
      }
      descartar_oferta_retraso: {
        Args: { p_id: string; p_motivo: string; p_nota: string }
        Returns: Json
      }
      detectar_preventas_retrasadas: { Args: never; Returns: number }
      dias_habiles_entre: {
        Args: { p_desde: string; p_hasta: string; p_solo_fijos?: boolean }
        Returns: number
      }
      disparar_avisos: { Args: never; Returns: number }
      elegir_compensacion: {
        Args: {
          p_auth_uid: string
          p_banco: string
          p_clabe: string
          p_codigo: string
          p_compensacion_id: string
          p_numero: string
          p_opcion: string
          p_titular: string
          p_token: string
        }
        Returns: Json
      }
      entregar_contra_entrega: { Args: { p_pedido_id: string }; Returns: Json }
      enviados_sin_entregar_panel: {
        Args: never
        Returns: {
          enviado_en: string
          pedido_id: string
        }[]
      }
      enviar_aviso_prueba: { Args: { p_programado: boolean }; Returns: number }
      enviar_existencia_mixto: {
        Args: {
          p_avisado_en: string
          p_nota: string
          p_origen: string
          p_pedido_id: string
        }
        Returns: Json
      }
      enviar_lo_de_existencia: {
        Args: {
          p_guia: string
          p_paqueteria: Database["public"]["Enums"]["paqueteria"]
          p_pedido_id: string
        }
        Returns: Json
      }
      enviar_mensaje_clienta: {
        Args: {
          p_auth_uid: string
          p_fotos: string[]
          p_numero: string
          p_pedido_numero: string
          p_texto: string
          p_token: string
          p_visto_hasta: number
        }
        Returns: Json
      }
      enviar_mensaje_panel: {
        Args: {
          p_conversacion_id: string
          p_fotos: string[]
          p_pedido_id: string
          p_texto: string
          p_visto_hasta: number
        }
        Returns: number
      }
      es_admin: { Args: never; Returns: boolean }
      es_administradora: { Args: never; Returns: boolean }
      es_personal: {
        Args: { p_roles: Database["public"]["Enums"]["rol_admin"][] }
        Returns: boolean
      }
      extender_plazo_pago: {
        Args: { p_horas: number; p_motivo: string; p_pago_id: string }
        Returns: Json
      }
      extender_plazos_masivo: {
        Args: { p_horas: number; p_motivo: string }
        Returns: number
      }
      foto_clienta: {
        Args: {
          p_auth_uid: string
          p_foto_id: string
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      fotos_mensajes_por_borrar: {
        Args: { p_tope?: number }
        Returns: Json
      }
      iniciar_plazo_liquidacion: { Args: { p_pago_id: string }; Returns: Json }
      liberar_reservas_vencidas: { Args: never; Returns: number }
      mantenimiento_diario: { Args: never; Returns: Json }
      marcar_aviso: {
        Args: { p_error?: string; p_id: number; p_resultado: string }
        Returns: undefined
      }
      marcar_aviso_rebotado: {
        Args: { p_aviso_id: number; p_nota: string }
        Returns: undefined
      }
      marcar_compensacion_transferida: {
        Args: {
          p_entregado_en?: string
          p_id: string
          p_medio?: string
          p_nota?: string
          p_punto_entrega?: string
          p_referencia: string
          p_ruta: string
        }
        Returns: Json
      }
      marcar_devolucion_enviada: {
        Args: { p_devolucion_id: string; p_enviado_en: string; p_guia: string }
        Returns: Json
      }
      marcar_devolucion_recibida: {
        Args: {
          p_devolucion_id: string
          p_nota: string
          p_punto_entrega?: string
        }
        Returns: Json
      }
      marcar_envio_codigo: {
        Args: { p_codigo_id: string; p_ok: boolean }
        Returns: undefined
      }
      marcar_existencia_entregada: {
        Args: { p_pedido_id: string }
        Returns: Json
      }
      marcar_leida_clienta: {
        Args: {
          p_auth_uid: string
          p_hasta_id: number
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      marcar_leida_panel: {
        Args: { p_conversacion_id: string; p_hasta_id: number }
        Returns: undefined
      }
      marcar_preventa_lista: { Args: { p_pedido_id: string }; Returns: Json }
      mensajes_clienta: {
        Args: {
          p_antes_id?: number
          p_auth_uid: string
          p_desde_id?: number
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      mensajes_de_pedido_panel: {
        Args: { p_limite?: number; p_pedido_id: string }
        Returns: Json
      }
      mensajes_para_constancia_panel: {
        Args: { p_limite?: number; p_pedido_id: string }
        Returns: Json
      }
      mi_pedido: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: Json
      }
      normalizar_busqueda: { Args: { p_texto: string }; Returns: string }
      obtener_config_publica: { Args: never; Returns: Json }
      obtener_pedido_publico: {
        Args: { p_email: string; p_numero: string }
        Returns: Json
      }
      obtener_terminos: { Args: { p_version?: string }; Returns: Json }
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
      panel_fila_preventa: { Args: { p_producto_id: string }; Returns: Json }
      panel_preventas: { Args: { p_producto_id?: string }; Returns: Json }
      paquetes_por_volver: {
        Args: never
        Returns: {
          cancelado_en: string
          guia: string
          numero: string
          pedido_id: string
          piezas: number
          regreso_pendiente_desde: string
        }[]
      }
      pedidos_de_clienta_panel: {
        Args: { p_cliente_id: string }
        Returns: {
          como_invitada: boolean
          creado_en: string
          email: string
          estado: Database["public"]["Enums"]["estado_pedido"]
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"]
          nombre_destinatario: string
          numero: string
          telefono: string
          total: number
        }[]
      }
      pedir_envio_existencia: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: Json
      }
      pendientes_aviso_privacidad: {
        Args: { p_respaldo_con_datos?: boolean }
        Returns: string[]
      }
      preventa_resumen: {
        Args: { p_producto_ids: string[] }
        Returns: {
          cupo: number
          lugares_restantes: number
          piezas_apartadas: number
          producto_id: string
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
      programar_recordatorios: { Args: never; Returns: number }
      publicar_terminos: {
        Args: { p_incluye_pena_l2: boolean; p_texto: string; p_version: string }
        Returns: Json
      }
      reabrir_compensacion: {
        Args: { p_id: string; p_motivo: string }
        Returns: Json
      }
      rechazar_devolucion: {
        Args: { p_devolucion_id: string; p_motivo: string; p_nota: string }
        Returns: Json
      }
      rechazar_revision: {
        Args: {
          p_comprobante_ids: string[]
          p_faltante?: number
          p_motivo: string
          p_pago_id: string
          p_tipo?: string
        }
        Returns: Json
      }
      recibir_devolucion_con_descuento: {
        Args: {
          p_descuento: number
          p_devolucion_id: string
          p_fotos: string[]
          p_motivo: string
          p_nota: string
          p_punto_entrega?: string
          p_reingresar?: boolean
        }
        Returns: Json
      }
      reclamar_credito_pendiente: {
        Args: {
          p_auth_uid: string
          p_codigo: string
          p_compensacion_id: string
        }
        Returns: Json
      }
      reembolso_por: {
        Args: { p: Database["public"]["Tables"]["pedidos"]["Row"] }
        Returns: string
      }
      reenviar_enlace_pedido: {
        Args: { p_pedido_id: string; p_revocar: boolean }
        Returns: Json
      }
      reenviar_enlace_vencido: { Args: { p_token: string }; Returns: Json }
      registrar_acceso_aviso: {
        Args: { p_aviso_id: number; p_token_hash: string }
        Returns: Json
      }
      registrar_bonificacion_pedido: {
        Args: {
          p_item_ids?: string[]
          p_monto: number
          p_nota: string
          p_pedido_id: string
          p_reclamado_en: string
          p_supuesto: string
        }
        Returns: Json
      }
      registrar_clienta_escribio: {
        Args: { p_escribio_en: string; p_nota: string; p_pago_id: string }
        Returns: Json
      }
      registrar_compensacion_manual: {
        Args: {
          p_causa: string
          p_devolucion_id?: string
          p_monto_de_pago: number
          p_nota: string
          p_opciones: string[]
          p_pedido_id: string
          p_reclamado_en?: string
        }
        Returns: string
      }
      registrar_comprobante: {
        Args: {
          p_auth_uid: string
          p_modo: string
          p_numero: string
          p_reemplaza_id?: string
          p_ruta: string
          p_sha256: string
          p_token: string
        }
        Returns: Json
      }
      registrar_devolucion_panel: {
        Args: {
          p_avisado_en: string
          p_item_ids: string[]
          p_nota: string
          p_origen: string
          p_pedido_id: string
          p_tipo: string
        }
        Returns: Json
      }
      registrar_eleccion_compensacion: {
        Args: {
          p_banco: string
          p_clabe: string
          p_id: string
          p_nota: string
          p_opcion: string
          p_telefono_coincide: boolean
          p_titular: string
        }
        Returns: Json
      }
      registrar_foto_clienta: {
        Args: {
          p_auth_uid: string
          p_numero: string
          p_ruta: string
          p_sha256: string
          p_token: string
        }
        Returns: Json
      }
      registrar_foto_panel: {
        Args: { p_conversacion_id: string; p_ruta: string; p_sha256: string }
        Returns: string
      }
      registrar_llegada: {
        Args: { p_item_ids?: string[]; p_pedido_id: string }
        Returns: Json
      }
      registrar_llegada_producto: {
        Args: {
          p_nota?: string
          p_piezas_llegaron: number
          p_variante_id: string
        }
        Returns: Json
      }
      registrar_pago_contra_entrega: {
        Args: { p_pedido_id: string }
        Returns: Json
      }
      registrar_pago_efectivo: { Args: { p_pedido_id: string }; Returns: Json }
      registrar_regreso_paquete: {
        Args: { p_nota: string; p_pedido_id: string; p_volvio: boolean }
        Returns: Json
      }
      repartir_fila: {
        Args: {
          p_esperar?: boolean
          p_llegaron?: number
          p_nota?: string
          p_variante_id: string
        }
        Returns: Json
      }
      reponer_credito_pedido: {
        Args: { p_pedido_id: string }
        Returns: undefined
      }
      reponer_pieza: {
        Args: {
          p_devolucion_id: string
          p_guia?: string
          p_paqueteria?: string
          p_piezas?: Json
        }
        Returns: Json
      }
      resolver_conversacion_panel: {
        Args: { p_conversacion_id: string }
        Returns: undefined
      }
      resumen_diario_tienda: { Args: never; Returns: number }
      revertir_pago_externo: {
        Args: { p_numero: string; p_referencia?: string }
        Returns: Json
      }
      revocar_acceso: { Args: { p_token: string }; Returns: undefined }
      rotar_accesos: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: Json
      }
      saltar_en_fila: {
        Args: { p_item_id: string; p_motivo: string }
        Returns: Json
      }
      salud_procesos: { Args: never; Returns: Json }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      solicitar_codigo: {
        Args: { p_email: string; p_numero: string }
        Returns: Json
      }
      solicitar_codigo_cancelacion: {
        Args: { p_auth_uid: string; p_numero: string; p_token: string }
        Returns: Json
      }
      solicitar_codigo_confirmacion: {
        Args: {
          p_auth_uid: string
          p_clabe: string
          p_compensacion_id: string
          p_numero: string
          p_opcion: string
          p_token: string
        }
        Returns: Json
      }
      solicitar_devolucion: {
        Args: {
          p_auth_uid: string
          p_codigo: string
          p_item_ids?: string[]
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      soy_personal: { Args: never; Returns: boolean }
      subidas_huerfanas: {
        Args: { p_dias?: number; p_tope?: number }
        Returns: Json
      }
      suscribir_avisame: {
        Args: { p_email: string; p_objetivo: string; p_tipo: string }
        Returns: string
      }
      suscribir_boletin: { Args: { p_email: string }; Returns: string }
      tareas_hoy: { Args: never; Returns: Json }
      tomar_avisos: {
        Args: { p_limite: number; p_pedido_id?: string }
        Returns: {
          caduca_en: string
          clave_idem: string | null
          creado_en: string
          datos: Json
          descartado_en: string | null
          enviado_en: string | null
          enviar_desde: string
          id: number
          intentos: number
          para: string
          pedido_id: string | null
          rebotado_en: string | null
          render: Json | null
          tipo: string
          tomado_en: string | null
          ultimo_error: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "avisos"
          isOneToOne: false
          isSetofReturn: true
        }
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
      ventas_por_mes: { Args: { p_meses?: number }; Returns: Json }
      version_esquema: { Args: never; Returns: number }
      vista_previa_llegada_producto: {
        Args: { p_piezas_llegaron: number; p_variante_id: string }
        Returns: Json
      }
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

