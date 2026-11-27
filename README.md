# Diagnóstico WiFi

Sitio web para ver qué le puedes mover a tu internet de casa. Se abre en el navegador del teléfono, sin instalar apps de fuera de la Play Store.

**Sitio:** https://alfredo829-dot.github.io/diagnostico-wifi/

## Cómo usarlo

1. Entra al link, de preferencia por el WiFi de tu casa.
2. Si quieres, escribe de cuántos megas es tu plan.
3. Dale a **Probar mi internet**.
4. En la pantalla de resultados, lo primero que ves es **qué te conviene hacer** (1 a 4 acciones), según lo que se midió. Si todo está bien, te lo dice y no te llena de consejos genéricos.
5. Si quieres mapear la casa: **Probar por lugares**, camina, nombra cada cuarto y prueba ahí.
6. Para tenerla a la mano: menú del navegador → **Agregar a pantalla de inicio** (es un atajo, no una app).

## Qué sí mide (de verdad, en el navegador)

- Velocidad de descarga y subida, ping, jitter y una estimación de pérdida de paquetes
- Ping con la red ocupada (bufferbloat, grado A–F)
- IP pública, compañía/ASN, ciudad aproximada, IPv4/IPv6
- Tipo de red que reporta el teléfono, cuando el navegador lo permite
- Comparación de DNS (Cloudflare, Google, Quad9, AdGuard) y cómo poner DNS privado en Android
- Tiempo de respuesta a Google, YouTube, WhatsApp, Facebook/Meta, Free Fire/Garena y Netflix/fast.com
- Historial en el teléfono (localStorage), gráfica sencilla, compartir o copiar

Usa los endpoints públicos y gratis de Cloudflare (`speed.cloudflare.com`), ipwho.is, ipify e IPv6 icanhazip, y DNS over HTTPS de cada proveedor. No hay claves ni servicios de paga.

## Qué no puede hacer una página web

No puede leer la señal en dBm, el canal, la banda, las redes de los vecinos ni el interior del módem. Si una web te muestra esos números, casi seguro están inventados. Para señal y frecuencia, en muchos teléfonos (incluido ColorOS) se ven en Ajustes → WiFi → detalles de tu red. Para cambiar canal, QoS o contraseña, entra al módem con las IPs que lista el sitio.

## Privacidad

Las pruebas salen de tu teléfono hacia esos servidores públicos. Los resultados se quedan en el navegador (localStorage). No hay cuenta ni servidor nuestro que los guarde.

## Uso para desarrolladores

Solo HTML, CSS y JS estáticos. Para probar en local:

```bash
python3 -m http.server 8080
```

Abre `http://127.0.0.1:8080/`.
