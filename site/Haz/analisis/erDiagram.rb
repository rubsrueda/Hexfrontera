erDiagram
    %% Core Organizational Entities
    organizaciones {
        UUID id PK
        VARCHAR nombre
        VARCHAR tipo
        VARCHAR email
        VARCHAR telefono
        TEXT direccion
        VARCHAR identificacion_fiscal
        BOOLEAN esta_activo
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    usuarios {
        UUID id PK
        VARCHAR email
        VARCHAR nombre_completo
        VARCHAR rol
        UUID organizacion_id FK
        BOOLEAN esta_activo
        VARCHAR idioma_preferido
        VARCHAR zona_horaria
        DECIMAL tarifa_por_hora
        INTEGER horas_semanales
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    %% Project Management Entities
    proyectos {
        UUID id PK
        VARCHAR nombre
        TEXT descripcion
        UUID cliente_id FK
        UUID gerente_proyecto_id FK
        VARCHAR estado
        VARCHAR fase
        VARCHAR prioridad
        DATE fecha_inicio
        DATE fecha_fin_planificada
        DATE fecha_fin_real
        DECIMAL presupuesto
        BOOLEAN es_facturable
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    tickets {
        UUID id PK
        VARCHAR titulo
        TEXT descripcion
        UUID cliente_id FK
        UUID creado_por FK
        UUID asignado_a FK
        UUID aprobado_por FK
        UUID confirmado_por FK
        VARCHAR estado
        VARCHAR conformidad
        VARCHAR prioridad
        VARCHAR categoria
        TIMESTAMP resuelto_en
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    %% Task Planning
    tareas_planificadas {
        UUID id PK
        VARCHAR titulo
        TEXT descripcion
        UUID proyecto_id FK
        UUID ticket_id FK
        UUID asignado_a FK
        UUID creado_por FK
        VARCHAR estado
        VARCHAR prioridad
        DECIMAL horas_planificadas
        DECIMAL horas_reales
        DATE fecha_inicio_planificada
        DATE fecha_fin_planificada
        DATE fecha_inicio_real
        DATE fecha_fin_real
        INTEGER porcentaje_completado
        TEXT entregable_esperado
        TEXT notas
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    dependencias_tareas {
        UUID id PK
        UUID tarea_predecesora_id FK
        UUID tarea_sucesora_id FK
        VARCHAR tipo_dependencia
        INTEGER dias_retraso
        TIMESTAMP creado_en
    }
    
    %% Activity Recording
    actividades {
        UUID id PK
        UUID usuario_id FK
        UUID tarea_planificada_id FK
        DATE fecha_actividad
        TIME hora_inicio
        TIME hora_fin
        DECIMAL duracion_horas
        UUID tipo_id FK
        TEXT descripcion
        TEXT causa_raiz
        TEXT solucion
        BOOLEAN es_facturable
        VARCHAR estado
        UUID aprobada_por FK
        TIMESTAMP aprobada_en
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    %% Reconciliation System
    auditorias_conciliacion {
        UUID id PK
        UUID usuario_id FK
        DATE fecha_auditoria
        VARCHAR tipo_auditoria
        VARCHAR estado
        VARCHAR severidad
        TEXT descripcion
        TEXT justificacion
        UUID escalada_a FK
        UUID resuelta_por FK
        TIMESTAMP resuelta_en
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    relaciones_auditoria_tarea {
        UUID id PK
        UUID auditoria_id FK
        UUID tarea_planificada_id FK
        TIMESTAMP creado_en
    }
    
    %% Notification System
    notificaciones {
        UUID id PK
        UUID usuario_id FK
        VARCHAR tipo
        VARCHAR titulo
        TEXT mensaje
        VARCHAR prioridad
        BOOLEAN esta_leida
        TIMESTAMP leida_en
        VARCHAR tipo_entidad_relacionada
        UUID id_entidad_relacionada
        TIMESTAMP expira_en
        TIMESTAMP creado_en
    }
    
    %% Impact Analysis
    analisis_impacto {
        UUID id PK
        UUID disparado_por_tarea_id FK
        VARCHAR tipo_analisis
        TEXT descripcion_impacto
        VARCHAR severidad
        JSONB acciones_recomendadas
        BOOLEAN esta_aprobado
        UUID aprobado_por FK
        TIMESTAMP aprobado_en
        TIMESTAMP creado_en
    }
    
    tareas_afectadas_impacto {
        UUID id PK
        UUID analisis_impacto_id FK
        UUID tarea_afectada_id FK
        VARCHAR tipo_impacto
        DATE fecha_fin_original
        DATE fecha_fin_nueva
        DECIMAL horas_adicionales
        TIMESTAMP creado_en
    }
    
    %% Configuration
    traducciones {
        UUID id PK
        VARCHAR codigo_idioma
        VARCHAR clave_traduccion
        TEXT valor_traduccion
        VARCHAR contexto
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    configuracion_sistema {
        UUID id PK
        VARCHAR clave_configuracion
        JSONB valor_configuracion
        TEXT descripcion
        BOOLEAN es_publico
        TIMESTAMP creado_en
        TIMESTAMP actualizado_en
    }
    
    %% Relationships
    organizaciones ||--o{ usuarios : "pertenece_a"
    organizaciones ||--o{ proyectos : "cliente"
    organizaciones ||--o{ tickets : "cliente"
    
    usuarios ||--o{ proyectos : "gerente"
    usuarios ||--o{ tickets : "creado_por"
    usuarios ||--o{ tickets : "asignado_a"
    usuarios ||--o{ tickets : "aprobado_por"
    usuarios ||--o{ tickets : "confirmado_por"
    usuarios ||--o{ tareas_planificadas : "asignado_a"
    usuarios ||--o{ tareas_planificadas : "creado_por"
    usuarios ||--o{ actividades : "realiza"
    usuarios ||--o{ actividades : "aprueba"
    usuarios ||--o{ auditorias_conciliacion : "auditado"
    usuarios ||--o{ auditorias_conciliacion : "escalada_a"
    usuarios ||--o{ auditorias_conciliacion : "resuelta_por"
    usuarios ||--o{ notificaciones : "recibe"
    usuarios ||--o{ analisis_impacto : "aprueba"
    
    proyectos ||--o{ tareas_planificadas : "contiene"
    tickets ||--o{ tareas_planificadas : "genera"
    
    tareas_planificadas ||--o{ dependencias_tareas : "predecesora"
    tareas_planificadas ||--o{ dependencias_tareas : "sucesora"
    tareas_planificadas ||--o{ actividades : "registra_tiempo"
    tareas_planificadas ||--o{ relaciones_auditoria_tarea : "auditada"
    tareas_planificadas ||--o{ analisis_impacto : "dispara"
    tareas_planificadas ||--o{ tareas_afectadas_impacto : "afectada"
    
    auditorias_conciliacion ||--o{ relaciones_auditoria_tarea : "relacionada"
    
    analisis_impacto ||--o{ tareas_afectadas_impacto : "analiza"