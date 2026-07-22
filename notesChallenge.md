## Problema

Una sola búsqueda a /search dispara ~24 requests secuenciales al mock
(1 getClubs + 7 getCourts + 16 getAvailableSlots, para placeId=ChIJW9fXNZNTtpURV6VYAumGQOw).

### Evidencia
$ time curl -s "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2026-07-25" -o /dev/null
real    0m18,574s

### Impacto
- Mucha latencia para endpoint de búsqueda (18s+)
- El mock limita a 60 req/min compartidas entre todos los clientes

## Posible Solución
Cache-aside en memoria + invalidación reactiva vía eventos (booking_created,
booking_canceled, club_updated, court_updated), implementado como un segundo
adapter del puerto AlquilaTuCanchaClient (decorator pattern)



curl -s "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2026-07-25" > afterdiff baseline-response.json after-cache.json && echo "misma respuesta, solo mas rapida"
misma respuesta, solo mas rapida