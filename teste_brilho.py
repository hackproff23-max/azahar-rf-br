#!/usr/bin/env python3
"""
teste_brilho.py - testes do brilho estourado nos personagens (Azahar, Vulkan).

Rode DENTRO do repo (~/azahar-rf-br).

Uso:
  python teste_brilho.py fp32 blocos   # teste 1: precisao total + sem blocos de luz
  python teste_brilho.py luz 0.6       # teste 2: reduz a luz dos personagens (0.6 = 60%)

Os modos podem ser combinados na mesma chamada. Cada modo mexe nos DOIS geradores
de shader (GLSL e SPIR-V), porque o Vulkan usa o SPIR-V por padrao e o OpenGLES
usa o GLSL. Os testes anteriores foram so no GLSL.
"""
import re
import sys

GLSL = "src/video_core/shader/generator/glsl_fs_shader_gen.cpp"
SPV = "src/video_core/shader/generator/spv_fs_shader_gen.cpp"


def ler(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def gravar(p, s):
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)


def modo_luz(fator_txt):
    f = float(fator_txt)
    if not 0.05 <= f <= 1.0:
        raise SystemExit("fator deve ficar entre 0.05 e 1.0")

    # ---- GLSL (OpenGLES) ----
    s = ler(GLSL)
    # desfaz o teste antigo do especular, se estiver aplicado
    s = s.replace(
        "secondary_fragment_color = vec4(0.0, 0.0, 0.0, clamp(specular_sum.a, 0.0, 1.0));",
        "secondary_fragment_color = clamp(specular_sum, vec4(0.0), vec4(1.0));",
    )
    padrao = re.compile(
        r"primary_fragment_color = (?:"
        r"clamp\(diffuse_sum, vec4\(0\.0\), vec4\(1\.0\)\)"
        r"|vec4\(1\.0, 0\.0, 0\.0, 1\.0\)"
        r"|vec4\(clamp\(diffuse_sum\.rgb \* [0-9.]+, 0\.0, 1\.0\), "
        r"clamp\(diffuse_sum\.a, 0\.0, 1\.0\)\)"
        r");"
    )
    novo = (
        "primary_fragment_color = vec4(clamp(diffuse_sum.rgb * %s, 0.0, 1.0), "
        "clamp(diffuse_sum.a, 0.0, 1.0));" % f
    )
    s, n = padrao.subn(lambda m: novo, s)
    if n != 1:
        raise SystemExit("GLSL: linha da iluminacao nao encontrada")
    gravar(GLSL, s)

    # ---- SPIR-V (Vulkan) ----
    s = ler(SPV)
    s = re.sub(
        r"    diffuse_sum = OpFMul\(vec_ids\.Get\(4\), diffuse_sum, "
        r"ConstF32\([^;]*\)\); // TESTE_LUZ\n",
        "",
        s,
    )
    alvo = (
        "    primary_fragment_color = OpFClamp(vec_ids.Get(4), diffuse_sum, zero_vec, one_vec);\n"
    )
    if s.count(alvo) != 1:
        raise SystemExit("SPIR-V: linha da iluminacao nao encontrada")
    ins = (
        "    diffuse_sum = OpFMul(vec_ids.Get(4), diffuse_sum, "
        "ConstF32(%sf, %sf, %sf, 1.f)); // TESTE_LUZ\n" % (f, f, f)
    )
    s = s.replace(alvo, ins + alvo)
    gravar(SPV, s)
    print("ok: luz dos personagens x%s (GLSL + SPIR-V)" % f)


def modo_fp32():
    s = ler(SPV)
    if "TESTE_FP32" in s:
        print("fp32: ja aplicado")
        return
    old = "half_combiners{half_combiners_}"
    if s.count(old) != 1:
        raise SystemExit("SPIR-V: trecho half_combiners nao encontrado")
    gravar(SPV, s.replace(old, "half_combiners{false /*TESTE_FP32*/}"))
    print("ok: combinadores em precisao total")


def modo_blocos():
    s = ler(SPV)
    if "TESTE_BLOCOS" in s:
        print("blocos: ja aplicado")
        return
    old = "light_blocks{light_blocks_}"
    if s.count(old) != 1:
        raise SystemExit("SPIR-V: trecho light_blocks nao encontrado")
    gravar(SPV, s.replace(old, "light_blocks{false /*TESTE_BLOCOS*/}"))
    print("ok: blocos de luz desligados")


def main(args):
    if not args:
        raise SystemExit(__doc__)
    i = 0
    while i < len(args):
        a = args[i]
        if a == "luz":
            if i + 1 >= len(args):
                raise SystemExit("uso: luz FATOR (ex.: luz 0.6)")
            modo_luz(args[i + 1])
            i += 2
        elif a == "fp32":
            modo_fp32()
            i += 1
        elif a == "blocos":
            modo_blocos()
            i += 1
        else:
            raise SystemExit("modo desconhecido: " + a)


if __name__ == "__main__":
    main(sys.argv[1:])
