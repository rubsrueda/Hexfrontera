-- =====================================================
-- NEXUS PPM - ESQUEMA DE BASE DE DATOS PARA SUPABASE
-- =====================================================

-- Nota: Supabase incluye automáticamente las extensiones necesarias
-- No es necesario crear extensiones manualmente

-- =====================================================
-- 1. ENTIDADES ORGANIZACIONALES
-- =====================================================

-- Organizaciones (Clientes y Proveedores)
CREATE TABLE organizaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre VARCHAR(255) NOT NULL,
    tipo VARCHAR(50) NOT NULL CHECK (tipo IN ('cliente', 'proveedor', 'interno')),
    email VARCHAR(255),
    telefono VARCHAR(50),
    direccion TEXT,
    identificacion_fiscal VARCHAR(100),
    esta_activo BOOLEAN DEFAULT true,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Usuarios del sistema (extiende auth.users de Supabase)
CREATE TABLE usuarios (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) UNIQUE NOT NULL,
    nombre_completo VARCHAR(255) NOT NULL,
    rol VARCHAR(50) NOT NULL CHECK (rol IN ('admin', 'pm', 'consultor', 'supervisor','usuario')),
    organizacion_id REFERENCES organizaciones(id),
    esta_activo BOOLEAN DEFAULT true,
    idioma_preferido VARCHAR(10) DEFAULT 'es',
    zona_horaria VARCHAR(100) DEFAULT 'America/Mexico_City',
    tarifa_por_hora DECIMAL(10,2),
    horas_semanales INTEGER DEFAULT 40,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 2. GESTIÓN DE PROYECTOS Y TICKETS
-- =====================================================

-- Proyectos
CREATE TABLE proyectos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre VARCHAR(255) NOT NULL,
    descripcion TEXT,
    cliente_id NOT NULL REFERENCES organizaciones(id),
    gerente_proyecto_id NOT NULL REFERENCES usuarios(id),
    estado VARCHAR(50) NOT NULL DEFAULT 'planificacion' CHECK (estado IN ('planificacion', 'activo', 'en_pausa', 'completado', 'cancelado')),
    fase varchar(50) NOT NULL DEFAULT 'INICIO' CHECK (fase IN ('INICIO', 'PLANIFICACION','EJECUCIÒN','SEGUIMIENTO','CIERRE'))
    prioridad VARCHAR(20) DEFAULT 'media' CHECK (prioridad IN ('baja', 'media', 'alta', 'critica')),
    fecha_inicio DATE,
    fecha_fin_planificada DATE,
    fecha_fin_real DATE,
    presupuesto DECIMAL(12,2),
    es_facturable BOOLEAN DEFAULT true,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tickets de soporte
CREATE TABLE tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titulo VARCHAR(255) NOT NULL,
    descripcion TEXT,
    cliente_id NOT NULL REFERENCES organizaciones(id),
    creado_por  NOT NULL REFERENCES usuarios(id),
    asignado_a REFERENCES usuarios(id),
    aprobado_por REFERENCES usuarios(id),
    confirmado_por REFERENCES usuarios(id),
    estado VARCHAR(50) NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto', 'en_progreso', 'resuelto', 'validacion','cerrado')),
    conformidad VARCHAR (50) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado','rechazado')),
    prioridad VARCHAR(20) DEFAULT 'media' CHECK (prioridad IN ('baja', 'media', 'alta', 'critica')),
    categoria VARCHAR(100),
    creado_por UUID NOT NULL REFERENCES usuarios(id),
    resuelto_en TIMESTAMP WITH TIME ZONE,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 3. PLANIFICACIÓN DE TAREAS
-- =====================================================

-- Tareas planificadas
CREATE TABLE tareas_planificadas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titulo VARCHAR(255) NOT NULL,
    descripcion TEXT,
    proyecto_id REFERENCES proyectos(id),
    ticket_id REFERENCES tickets(id),
    asignado_a  NOT NULL REFERENCES usuarios(id),
    creado_por  NOT NULL REFERENCES usuarios(id),
    estado VARCHAR(50) NOT NULL DEFAULT 'planificada' CHECK (estado IN ('planificada', 'en_progreso', 'completada', 'cancelada', 'bloqueada')),
    prioridad VARCHAR(20) DEFAULT 'media' CHECK (prioridad IN ('baja', 'media', 'alta', 'critica')),
    horas_planificadas DECIMAL(6,2) NOT NULL,
    horas_reales DECIMAL(6,2) DEFAULT 0,
    fecha_inicio_planificada DATE,
    fecha_fin_planificada DATE,
    fecha_inicio_real DATE,
    fecha_fin_real DATE,
    porcentaje_completado INTEGER DEFAULT 0 CHECK (porcentaje_completado >= 0 AND porcentaje_completado <= 100),
    entregable_esperado TEXT,
    notas TEXT,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Restricción: una tarea debe pertenecer a un proyecto O a un ticket (todo usuario tendrà un proyecto "propio" donde caeran actividades personales)
    CONSTRAINT chk_proyecto_o_ticket CHECK (
        (proyecto_id IS NOT NULL AND ticket_id IS NULL) OR 
        (proyecto_id IS NULL AND ticket_id IS NOT NULL)
    )
);

-- Dependencias entre tareas
CREATE TABLE dependencias_tareas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tarea_predecesora_id NOT NULL REFERENCES tareas_planificadas(id) ON DELETE CASCADE,
    tarea_sucesora_id NOT NULL REFERENCES tareas_planificadas(id) ON DELETE CASCADE,
    tipo_dependencia VARCHAR(30) DEFAULT 'fin_a_inicio' CHECK (tipo_dependencia IN ('fin_a_inicio', 'inicio_a_inicio', 'fin_a_fin', 'inicio_a_fin')),
    dias_retraso INTEGER DEFAULT 0,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Una tarea no puede depender de sí misma
    CONSTRAINT chk_no_auto_dependencia CHECK (tarea_predecesora_id != tarea_sucesora_id),
    -- Evitar dependencias duplicadas
    UNIQUE(tarea_predecesora_id, tarea_sucesora_id)
);

-- =====================================================
-- 4. REGISTRO DE ACTIVIDADES
-- =====================================================

-- Registro de actividades (tiempo trabajado)
CREATE TABLE actividades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id NOT NULL REFERENCES usuarios(id),
    tarea_planificada_id NOT NULL REFERENCES tareas_planificadas(id),
    fecha_actividad DATE NOT NULL,
    hora_inicio TIME,
    hora_fin TIME,
    duracion_horas DECIMAL(4,2) NOT NULL CHECK (duracion_horas > 0),
    tipo_id NOT NULL REFERENCES tareas_tipo(id),
    descripcion TEXT NOT NULL,
    causa_raiz TEXT,
    solucion TEXT,
    es_facturable BOOLEAN DEFAULT true,
    estado VARCHAR(20) DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
    aprobada_por  REFERENCES usuarios(id),
    aprobada_en TIMESTAMP WITH TIME ZONE,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 5. SISTEMA DE CONCILIACIÓN
-- =====================================================

-- Auditorías de conciliación
CREATE TABLE auditorias_conciliacion (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id NOT NULL REFERENCES usuarios(id),
    fecha_auditoria DATE NOT NULL,
    tipo_auditoria VARCHAR(50) NOT NULL CHECK (tipo_auditoria IN ('hueco_tiempo', 'desviacion_tarea', 'tarea_vencida', 'tarea_ignorada')),
    estado VARCHAR(20) DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'justificada', 'escalada', 'resuelta')),
    severidad VARCHAR(20) DEFAULT 'media' CHECK (severidad IN ('baja', 'media', 'alta')),
    descripcion TEXT NOT NULL,
    justificacion TEXT,
    escalada_a  REFERENCES usuarios(id),
    resuelta_por  REFERENCES usuarios(id),
    resuelta_en TIMESTAMP WITH TIME ZONE,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Relación entre auditorías y tareas afectadas
CREATE TABLE relaciones_auditoria_tarea (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auditoria_id NOT NULL REFERENCES auditorias_conciliacion(id) ON DELETE CASCADE,
    tarea_planificada_id NOT NULL REFERENCES tareas_planificadas(id),
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 6. SISTEMA DE NOTIFICACIONES
-- =====================================================

-- Notificaciones del sistema
CREATE TABLE notificaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id NOT NULL REFERENCES usuarios(id),
    tipo VARCHAR(50) NOT NULL CHECK (tipo IN ('conciliacion', 'fecha_limite', 'escalacion', 'aprobacion', 'general')),
    titulo VARCHAR(255) NOT NULL,
    mensaje TEXT NOT NULL,
    prioridad VARCHAR(20) DEFAULT 'media' CHECK (prioridad IN ('baja', 'media', 'alta')),
    esta_leida BOOLEAN DEFAULT false,
    leida_en TIMESTAMP WITH TIME ZONE,
    tipo_entidad_relacionada VARCHAR(50), -- 'tarea', 'proyecto', 'auditoria', etc.
    id_entidad_relacionada UUID,
    expira_en TIMESTAMP WITH TIME ZONE,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 7. ANÁLISIS E INTELIGENCIA
-- =====================================================

-- Análisis de impacto de cambios
CREATE TABLE analisis_impacto (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    disparado_por_tarea_id NOT NULL REFERENCES tareas_planificadas(id),
    tipo_analisis VARCHAR(50) NOT NULL CHECK (tipo_analisis IN ('cascada_retraso', 'conflicto_recurso', 'impacto_presupuesto')),
    descripcion_impacto TEXT NOT NULL,
    severidad VARCHAR(20) DEFAULT 'media' CHECK (severidad IN ('baja', 'media', 'alta', 'critica')),
    acciones_recomendadas JSONB,
    esta_aprobado BOOLEAN DEFAULT false,
    aprobado_por UUID REFERENCES usuarios(id),
    aprobado_en TIMESTAMP WITH TIME ZONE,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tareas afectadas por el análisis de impacto
CREATE TABLE tareas_afectadas_impacto (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analisis_impacto_id NOT NULL REFERENCES analisis_impacto(id) ON DELETE CASCADE,
    tarea_afectada_id NOT NULL REFERENCES tareas_planificadas(id),
    tipo_impacto VARCHAR(50) NOT NULL CHECK (tipo_impacto IN ('retrasada', 'conflicto_recurso', 'presupuesto_excedido')),
    fecha_fin_original DATE,
    fecha_fin_nueva DATE,
    horas_adicionales DECIMAL(6,2) DEFAULT 0,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 8. CONFIGURACIÓN E INTERNACIONALIZACIÓN
-- =====================================================

-- Tareas tipo
CREATE TABLE traducciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo_tarea VARCHAR(10) NOT NULL
);

-- Traducciones para internacionalización
CREATE TABLE traducciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo_idioma VARCHAR(10) NOT NULL,
    clave_traduccion VARCHAR(255) NOT NULL,
    valor_traduccion TEXT NOT NULL,
    contexto VARCHAR(100),
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(codigo_idioma, clave_traduccion)
);

-- Configuración del sistema
CREATE TABLE configuracion_sistema (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clave_configuracion VARCHAR(100) UNIQUE NOT NULL,
    valor_configuracion JSONB NOT NULL,
    descripcion TEXT,
    es_publico BOOLEAN DEFAULT false,
    creado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    actualizado_en TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================
-- 9. POLÍTICAS RLS (ROW LEVEL SECURITY) PARA SUPABASE
-- =====================================================

-- Habilitar RLS en todas las tablas
ALTER TABLE organizaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE proyectos ENABLE ROW LEVEL SECURITY;
ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE tareas_planificadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE dependencias_tareas ENABLE ROW LEVEL SECURITY;
ALTER TABLE actividades ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditorias_conciliacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE relaciones_auditoria_tarea ENABLE ROW LEVEL SECURITY;
ALTER TABLE notificaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_impacto ENABLE ROW LEVEL SECURITY;
ALTER TABLE tareas_afectadas_impacto ENABLE ROW LEVEL SECURITY;
ALTER TABLE traducciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE configuracion_sistema ENABLE ROW LEVEL SECURITY;

-- Políticas básicas (se pueden personalizar según necesidades específicas)

-- Los usuarios solo pueden ver sus propios datos
CREATE POLICY "Los usuarios pueden ver su propia información" ON usuarios
    FOR SELECT USING (auth.uid() = id);

-- Los usuarios pueden ver actividades donde están involucrados
CREATE POLICY "Ver actividades propias" ON actividades
    FOR SELECT USING (auth.uid() = usuario_id);

-- Los usuarios pueden ver proyectos donde participan
CREATE POLICY "Ver proyectos asignados" ON proyectos
    FOR SELECT USING (
        auth.uid() = gerente_proyecto_id OR
        EXISTS (
            SELECT 1 FROM tareas_planificadas tp 
            WHERE tp.proyecto_id = proyectos.id 
            AND tp.asignado_a = auth.uid()
        )
    );

-- Los usuarios pueden ver sus propias tareas
CREATE POLICY "Ver tareas asignadas" ON tareas_planificadas
    FOR SELECT USING (auth.uid() = asignado_a OR auth.uid() = creado_por);

-- Los usuarios pueden ver sus propias notificaciones
CREATE POLICY "Ver notificaciones propias" ON notificaciones
    FOR SELECT USING (auth.uid() = usuario_id);

-- Configuración pública puede ser vista por todos los usuarios autenticados
CREATE POLICY "Ver configuración pública" ON configuracion_sistema
    FOR SELECT USING (es_publico = true AND auth.role() = 'authenticated');

-- Traducciones pueden ser vistas por todos los usuarios autenticados
CREATE POLICY "Ver traducciones" ON traducciones
    FOR SELECT USING (auth.role() = 'authenticated');

-- =====================================================
-- 10. ÍNDICES PARA OPTIMIZACIÓN
-- =====================================================

-- Índices para consultas frecuentes
CREATE INDEX idx_actividades_usuario_fecha ON actividades(usuario_id, fecha_actividad);
CREATE INDEX idx_actividades_tarea ON actividades(tarea_planificada_id);
CREATE INDEX idx_tareas_planificadas_asignado ON tareas_planificadas(asignado_a);
CREATE INDEX idx_tareas_planificadas_proyecto ON tareas_planificadas(proyecto_id);
CREATE INDEX idx_tareas_planificadas_estado ON tareas_planificadas(estado);
CREATE INDEX idx_auditorias_usuario_estado ON auditorias_conciliacion(usuario_id, estado);
CREATE INDEX idx_notificaciones_usuario_no_leidas ON notificaciones(usuario_id, esta_leida);
CREATE INDEX idx_dependencias_predecesora ON dependencias_tareas(tarea_predecesora_id);
CREATE INDEX idx_dependencias_sucesora ON dependencias_tareas(tarea_sucesora_id);
CREATE INDEX idx_usuarios_organizacion ON usuarios(organizacion_id);
CREATE INDEX idx_proyectos_cliente ON proyectos(cliente_id);
CREATE INDEX idx_proyectos_gerente ON proyectos(gerente_proyecto_id);
CREATE INDEX idx_tickets_asignado ON tickets(asignado_a);
CREATE INDEX idx_tickets_cliente ON tickets(cliente_id);

-- =====================================================
-- 11. FUNCIONES Y TRIGGERS PARA SUPABASE
-- =====================================================

-- Función para actualizar el timestamp de actualizado_en
CREATE OR REPLACE FUNCTION actualizar_timestamp_modificacion()
RETURNS TRIGGER AS $$
BEGIN
    NEW.actualizado_en = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Aplicar el trigger a las tablas principales
CREATE TRIGGER actualizar_organizaciones_timestamp BEFORE UPDATE ON organizaciones FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();
CREATE TRIGGER actualizar_usuarios_timestamp BEFORE UPDATE ON usuarios FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();
CREATE TRIGGER actualizar_proyectos_timestamp BEFORE UPDATE ON proyectos FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();
CREATE TRIGGER actualizar_tickets_timestamp BEFORE UPDATE ON tickets FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();
CREATE TRIGGER actualizar_tareas_planificadas_timestamp BEFORE UPDATE ON tareas_planificadas FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();
CREATE TRIGGER actualizar_actividades_timestamp BEFORE UPDATE ON actividades FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();
CREATE TRIGGER actualizar_auditorias_timestamp BEFORE UPDATE ON auditorias_conciliacion FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp_modificacion();

-- Función para sincronizar usuario con auth.users
CREATE OR REPLACE FUNCTION manejar_nuevo_usuario()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.usuarios (id, email, nombre_completo, rol)
    VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'nombre_completo', NEW.email), 'consultor');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger para crear usuario automáticamente cuando se registra
CREATE TRIGGER crear_usuario_en_registro
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION manejar_nuevo_usuario();

-- =====================================================
-- 12. DATOS INICIALES (SEEDS)
-- =====================================================

-- Configuraciones iniciales del sistema
INSERT INTO configuracion_sistema (clave_configuracion, valor_configuracion, descripcion, es_publico) VALUES
('horas_trabajo_diarias_default', '8', 'Horas de trabajo por defecto por día', true),
('dias_recordatorio_conciliacion', '3', 'Días antes de recordar conciliación pendiente', false),
('dias_escalacion_auditoria', '7', 'Días antes de escalar auditorías sin resolver', false),
('idiomas_soportados', '["es", "en", "pt"]', 'Idiomas soportados por el sistema', true),
('zona_horaria_default', 'America/Mexico_City', 'Zona horaria por defecto del sistema', true);

-- Traducciones básicas en español
INSERT INTO traducciones (codigo_idioma, clave_traduccion, valor_traduccion, contexto) VALUES
('es', 'comun.guardar', 'Guardar', 'botones'),
('es', 'comun.cancelar', 'Cancelar', 'botones'),
('es', 'comun.editar', 'Editar', 'botones'),
('es', 'comun.eliminar', 'Eliminar', 'botones'),
('es', 'tareas.estado.planificada', 'Planificada', 'estado_tarea'),
('es', 'tareas.estado.en_progreso', 'En Progreso', 'estado_tarea'),
('es', 'tareas.estado.completada', 'Completada', 'estado_tarea'),
('es', 'conciliacion.hueco_tiempo', 'Hueco de Tiempo', 'tipos_auditoria'),
('es', 'conciliacion.desviacion_tarea', 'Desviación de Tarea', 'tipos_auditoria'),
('es', 'roles.admin', 'Administrador', 'roles_usuario'),
('es', 'roles.pm', 'Gerente de Proyecto', 'roles_usuario'),
('es', 'roles.consultor', 'Consultor', 'roles_usuario'),
('es', 'roles.supervisor', 'Supervisor', 'roles_usuario');

-- Traducciones básicas en inglés
INSERT INTO traducciones (codigo_idioma, clave_traduccion, valor_traduccion, contexto) VALUES
('en', 'comun.guardar', 'Save', 'botones'),
('en', 'comun.cancelar', 'Cancel', 'botones'),
('en', 'comun.editar', 'Edit', 'botones'),
('en', 'comun.eliminar', 'Delete', 'botones'),
('en', 'tareas.estado.planificada', 'Planned', 'estado_tarea'),
('en', 'tareas.estado.en_progreso', 'In Progress', 'estado_tarea'),
('en', 'tareas.estado.completada', 'Completed', 'estado_tarea'),
('en', 'conciliacion.hueco_tiempo', 'Time Gap', 'tipos_auditoria'),
('en', 'conciliacion.desviacion_tarea', 'Task Deviation', 'tipos_auditoria'),
('en', 'roles.admin', 'Administrator', 'roles_usuario'),
('en', 'roles.pm', 'Project Manager', 'roles_usuario'),
('en', 'roles.consultor', 'Consultant', 'roles_usuario'),
('en', 'roles.supervisor', 'Supervisor', 'roles_usuario');