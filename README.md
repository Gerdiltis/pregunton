# Preguntón

Quiz y encuestas en directo para clase, de código abierto. El profesor presenta; los alumnos entran con un enlace, un QR o un código, sin crear cuenta.

- Quiz con temporizador, puntos por rapidez, clasificación y podio
- Encuestas en directo
- Gráfica a elegir en cada pregunta: barras, columnas o anillo
- Resultados de cada sesión, con descarga en Excel (con apodos) y PDF (sin ellos)
- Pensado para 150 alumnos a la vez en el plan gratuito de Supabase

## Desarrollo

Requiere Node 24 o posterior, Docker y la CLI de Supabase.

```bash
npm install
supabase start
cp .env.example .env   # pega la clave «publishable» que muestra `supabase status`
npm run dev
```

Pruebas: `npm run test:db` (sin Docker), `npm run test:e2e` y `npm run test:load` (con Supabase local).

## Instalar tu propia copia

1. Crea un proyecto en Supabase y aplica las migraciones: `supabase link` y `supabase db push --remote`.
2. En Authentication, desactiva el registro de usuarios y crea tu usuario.
3. Dale permiso en el editor SQL:
   ```sql
   insert into public.profiles (id, role)
   select id, 'admin' from auth.users where email = 'tu-email';
   ```
4. En GitHub, activa Pages con «GitHub Actions» y crea las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Usa solo la clave pública, nunca la secreta.

Para añadir más profesores, crea su usuario e inserta su perfil con el rol `creator`. Cada uno ve solo sus presentaciones.

## Datos de los alumnos

En su navegador se guardan el apodo, un identificador aleatorio y su historial. En Supabase se guardan el apodo y las respuestas de cada sesión. Los resultados se conservan hasta que borres la presentación.

## Cómo funciona

Los alumnos se reparten en canales de 40 y el presentador avisa a cada canal con 600 ms de diferencia, para respetar el límite de 100 mensajes por segundo del plan gratuito. Cada pregunta empieza a una hora común tras una cuenta atrás. Todas las comprobaciones están en funciones SQL: `supabase/migrations`.

Licencia [MIT](LICENSE).
