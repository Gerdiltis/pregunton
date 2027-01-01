# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Preguntón: quiz y encuestas en directo para clase (React + Vite en GitHub Pages, Supabase como único backend). Interfaz, comentarios, mensajes de error y commits van en español.

## Comandos

Requiere Node 24+, Docker y la CLI de Supabase.

```bash
supabase start                 # backend local; aplica las migraciones al crear la base
supabase migration up          # aplica una migración nueva a la base local ya creada
npm run dev                    # necesita .env (ver .env.example y `supabase status`)
npm run build                  # tsc --noEmit + vite build; no hay linter
npm run test:db                # SQL sobre PGlite en memoria, sin Docker
npm run test:e2e               # Playwright con el Chrome instalado; necesita Supabase local
npm run test:load -- 150       # clase simulada de N alumnos; necesita Supabase local
```

Una sola prueba:

```bash
node --test --test-name-pattern="invitado" tests/db.test.mjs
npx playwright test tests/results.spec.ts
npx playwright test -g "parte del título"
```

Los e2e arrancan su propio Vite (puertos 5200 y siguientes) y crean un administrador de prueba; no hace falta `npm run dev`. Dejan capturas en `test-results/shots/`: míralas tras cambios de diseño, porque las pruebas solo detectan desbordes.

Si `supabase start` falla por una imagen inexistente después de `supabase link`, borra `supabase/.temp/rest-version`.

## Publicación

Cada push a `main` ejecuta `test:db` y `build`, y publica la web. **Las migraciones no se aplican solas**: ejecuta `supabase db push --remote` antes de publicar código que dependa de ellas. Las ya aplicadas no se editan; crea otra. `tests/db.test.mjs` carga cada migración por su nombre: añade allí las nuevas.

## Arquitectura

### La lógica está en SQL

No hay servidor propio. Puntos, plazos, permisos y cambios de fase se deciden en las funciones de `supabase/migrations/`; el cliente solo los muestra. Una migración posterior puede redefinir una función: busca siempre la última versión.

- **Invitados (`anon`)**: sin acceso a ninguna tabla. Solo usan `find_session`, `join_session`, `get_state` y `submit_answer`, y se identifican con un token aleatorio creado en su navegador (la base guarda solo su hash).
- **Profesores (`authenticated` con fila en `profiles`)**: RLS limita cada uno a sus presentaciones. Las funciones de sesión son `security definer` y comprueban al dueño con `assert_host`.
- Toda función nueva es ejecutable por cualquiera por defecto: hay que hacer `revoke execute` y después el `grant` justo.
- La solución vive en `slide_answers`, aparte de `slides`, para que no llegue al alumno antes de cerrar la pregunta.
- Los errores son códigos (`raise exception 'nickname_taken'`) que `src/lib/supabase.ts` traduce. Un código sin traducción se muestra como fallo de conexión.

### Sesión en directo

Fases: `lobby → question → results → leaderboard (solo quiz) → question … → ended`. `sessions.version` sube en cada cambio: `advance_session` exige la versión actual para que un doble clic no avance dos pasos, y los clientes descartan estados más antiguos.

`public_state` construye lo que ven todos y `host_state` le añade los datos del profesor. Al añadir un campo, actualiza también `src/lib/types.ts`.

El reparto está diseñado para 150 alumnos en el plan gratuito de Supabase (100 mensajes/s):

- 40 alumnos por canal privado `s:<sesión>:<shard>`. El navegador del profesor llama a `push_state` canal a canal, con 600 ms de pausa (`src/lib/realtime.ts`).
- Cada pregunta empieza 4 s después de avanzar, a una hora común (`starts_at`), para que el aviso llegue a todos los canales antes. Los relojes se corrigen con `syncClock`. Si cambias el número de canales, la pausa o el aforo (180), comprueba que el reparto sigue cabiendo en esos 4 s y repite la prueba de carga.
- Los avisos pueden perderse: el alumno también consulta `get_state` periódicamente. El profesor consulta `host_state` cada segundo y su pestaña es la que cierra la pregunta al acabar el tiempo.

### Resultados

`start_session` guarda en `sessions.slides` una copia de las preguntas, y `session_results` lee de ella. Por eso editar o borrar preguntas no altera resultados antiguos, y `responses.slide_id` no tiene clave foránea a propósito. Devuelve todo en una llamada porque la API corta las consultas en 1000 filas.

`src/lib/export.ts` genera los archivos en el navegador y se importa solo al pulsar el botón, para que los alumnos no descarguen esas librerías. **El Excel lleva apodos; el PDF no debe llevarlos.** Las fuentes `.ttf` de `src/assets` son solo para el PDF; los caracteres que no cubren se dibujan como imagen.

### Interfaz

- `HashRouter` y `base: './'` permiten servir la web desde una subcarpeta de GitHub Pages.
- CSS propio en un único `src/styles.css`, con clases globales: comprueba que un nombre nuevo no exista ya.
- Los colores de las opciones A–F se eligieron para distinguirse con daltonismo. El color nunca va solo: siempre acompaña a la letra.
- `docs/estudio-ux.md` explica las decisiones sobre la pantalla de acceso: un solo campo, sin navegación ni registro para el alumno.
