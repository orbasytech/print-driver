//go:build windows

package main

// Checagem rápida da máquina que compartilha a impressora.
//
// Com a máquina desligada, o Windows segura a impressão numa conexão de rede
// (`\\MAQUINA\Impressora`) por cerca de 2 minutos e depois aceita o trabalho
// na fila local, entregando o cupom quando ela voltar. Para o app isso é uma
// requisição presa e, se ele desistir e reenviar, um cupom duplicado depois.
//
// Antes de imprimir, o helper tenta abrir conexão TCP com a máquina nas portas
// que o compartilhamento de impressora usa: 445 (SMB, pipes nomeados) e 135
// (RPC, que o Windows 11 usa por padrão). Se nenhuma responder dentro do
// prazo, a impressão falha na hora e nenhum trabalho é criado.

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"
)

const reachabilityTimeout = 5 * time.Second

var printSharePorts = []string{"445", "135"}

// connectionHost devolve MAQUINA de `\\MAQUINA\Impressora`.
func connectionHost(name string) string {
	host := strings.TrimPrefix(name, `\\`)
	if i := strings.IndexByte(host, '\\'); i >= 0 {
		host = host[:i]
	}
	return host
}

// checkShareHost tenta as portas em paralelo; basta uma responder. O prazo
// inclui a resolução do nome.
func checkShareHost(host string, timeout time.Duration) error {
	if host == "" {
		return errors.New("nome da máquina vazio")
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	var dialer net.Dialer
	results := make(chan error, len(printSharePorts))
	for _, port := range printSharePorts {
		go func(port string) {
			conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
			if err == nil {
				conn.Close()
			}
			results <- err
		}(port)
	}

	var lastErr error
	for range printSharePorts {
		err := <-results
		if err == nil {
			return nil
		}
		lastErr = err
	}
	return lastErr
}

func unreachableMessage(host string, timeout time.Duration, err error) string {
	return fmt.Sprintf(
		"o computador %s, que compartilha a impressora, não respondeu em %d s. Verifique se ele está ligado e na mesma rede (%v)",
		host, int(timeout.Seconds()), err,
	)
}
