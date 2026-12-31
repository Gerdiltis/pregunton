# Estudio de las pantallas de acceso

Observación pasiva con [REA](https://github.com/morluto/rea) 7.2.0 (`inspect-web-page`) el 31 de diciembre de 2026, en un Chrome temporal y sin iniciar sesión. Solo se miraron las páginas públicas `kahoot.it` y `menti.com`. No se extrajo su código. Las partidas en directo no se observaron: lo relativo a ellas parte de funciones conocidas de ambos productos.

| Observado | Decisión en Preguntón |
|---|---|
| Las dos páginas piden un código en un único campo. | La portada tiene un campo y un botón. Con el enlace o el QR no hace falta código. |
| Mentimeter usa un título que explica la acción y dice dónde está el código. | El título del campo dice qué escribir y de dónde sale. |
| Mentimeter reserva una zona de alerta para lectores de pantalla. | Los errores usan `role="alert"` y los cambios de estado, `role="status"`. |
| Kahoot muestra navegación a otras secciones (Descubre, Estudiar, Jugar, Crea). | El alumno no ve navegación: solo lo que toca hacer en cada momento. |
| Mentimeter muestra registro y aviso de cookies. | Sin registro, sin cookies de seguimiento y sin aviso. |

Código, nombre, colores, iconos y textos son propios.
