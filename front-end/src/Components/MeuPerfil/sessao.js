export function cabecalhoSessao() {
  const token = JSON.parse(localStorage.getItem('authUser') || '{}')?.token;
  return { Authorization: 'Bearer ' + (token || '') };
}
