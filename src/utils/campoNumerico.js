// Lógica compartida de los campos numéricos (components/CampoNumero.jsx y CampoMoneda.jsx).
//
// Problema que resuelve: muchos formularios guardan 0 o 1 cuando el campo queda vacío (`parseFloat(v) || 0`) y vuelven a
// mostrar ese valor al instante, así que nunca se podía borrar el último dígito para escribir otra cantidad. Los campos
// ahora muestran lo que se está escribiendo mientras se edita (el "borrador") y recién al salir completan lo que falta.

// Valor con el que se completa un campo que quedó vacío al salir: el mínimo si es mayor a 0 (una cantidad no puede ser 0
// si el mínimo es 1) y, si no, 0. Nunca queda un número vacío o null.
export function valorAlDejarVacio(min) {
  const m = Number(min);
  return Number.isFinite(m) && m > 0 ? m : 0;
}

// Pone un valor en el <input> y avisa con un evento `input` real, así el `onChange` de quien usa el campo se entera
// igual que si se hubiera escrito a mano (React no escucha cambios hechos con `input.value = ...`).
export function asignarValor(input, valor) {
  const asignar = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  asignar.call(input, String(valor));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function completarVacio(input, min) {
  asignarValor(input, valorAlDejarVacio(min));
}

// Número que trae un texto pegado, listo para un <input type="number"> ("5496.47"), o null si no hay ninguno.
// Un campo numérico del navegador no entiende "5.496,47" (el formato de acá) y se lo come mal; esto lo interpreta antes:
//  - con punto y coma, el que está más a la derecha es el decimal y el otro separa miles ("5.496,47" y "5,496.47");
//  - con una sola coma, es decimal ("12,5"); con varias, separan miles ("1,234,567");
//  - con puntos solos: varios separan miles; uno solo con exactamente tres dígitos detrás ("1.500") son miles, como se
//    escribe acá, salvo que empiece con 0 ("0.125"); si no ("12.5", "5496.47") es decimal.
// Se ignoran el símbolo de moneda, los espacios y cualquier otra letra.
export function numeroPegado(texto) {
  const limpio = String(texto ?? '').replace(/[^\d.,-]/g, '');
  const negativo = limpio.trim().startsWith('-');
  const cuerpo = limpio.replace(/-/g, '');
  if (!/\d/.test(cuerpo)) return null;
  const ultimoPunto = cuerpo.lastIndexOf('.');
  const ultimaComa = cuerpo.lastIndexOf(',');
  let entera;
  let decimales = '';
  const partir = (pos) => { entera = cuerpo.slice(0, pos); decimales = cuerpo.slice(pos + 1); };
  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    partir(Math.max(ultimoPunto, ultimaComa));
  } else if (ultimaComa >= 0) {
    if ((cuerpo.match(/,/g) || []).length === 1) partir(ultimaComa);
    else entera = cuerpo;
  } else if (ultimoPunto >= 0) {
    const unico = (cuerpo.match(/\./g) || []).length === 1;
    const tresDetras = cuerpo.length - ultimoPunto - 1 === 3;
    const comoMiles = !unico || (tresDetras && !cuerpo.startsWith('0') && ultimoPunto <= 3);
    if (comoMiles) entera = cuerpo;
    else partir(ultimoPunto);
  } else {
    entera = cuerpo;
  }
  const digitos = entera.replace(/\D/g, '') || '0';
  const resto = decimales.replace(/\D/g, '');
  return `${negativo ? '-' : ''}${digitos}${resto ? `.${resto}` : ''}`;
}

// onPaste de los campos numéricos: si lo pegado trae un número, lo pone ya interpretado (ver numeroPegado).
export function pegarNumero(evento) {
  const numero = numeroPegado(evento.clipboardData?.getData('text'));
  if (numero === null) return;
  evento.preventDefault();
  asignarValor(evento.target, numero);
}
