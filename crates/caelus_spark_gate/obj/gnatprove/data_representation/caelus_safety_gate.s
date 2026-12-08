	.file	"caelus_safety_gate.adb"
	.text
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_berth_ukc
	.def	caelus_spark_verify_berth_ukc;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_berth_ukc
caelus_spark_verify_berth_ukc:
.LFB2:
	.seh_endprologue
	movq	64(%rsp), %rax
	subq	%r8, %rax
	movq	%rcx, %r10
	movq	%rdx, %rcx
	subq	%r9, %rax
	subq	40(%rsp), %rax
	cmpq	72(%rsp), %rax
	setge	%al
	cmpq	48(%rsp), %r10
	setle	%dl
	cmpq	56(%rsp), %rcx
	setle	%cl
	andl	%ecx, %edx
	andl	%edx, %eax
	ret
	.seh_endproc
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_colreg_rule19
	.def	caelus_spark_verify_colreg_rule19;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_colreg_rule19
caelus_spark_verify_colreg_rule19:
.LFB3:
	.seh_endprologue
	xorl	%eax, %eax
	cmpl	40(%rsp), %r9d
	jb	.L3
	movl	$1, %eax
	cmpl	$1999, %ecx
	ja	.L3
	movl	%r8d, %r8d
	movl	%edx, %edx
	movl	56(%rsp), %ecx
	imulq	$85, %rdx, %rdx
	imulq	$100, %r8, %r8
	cmpq	%r8, %rdx
	setnb	%al
	cmpl	%ecx, 48(%rsp)
	setnb	%dl
	andl	%edx, %eax
.L3:
	ret
	.seh_endproc
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_colreg19
	.def	caelus_spark_verify_colreg19;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_colreg19
caelus_spark_verify_colreg19:
.LFB4:
	.seh_endprologue
	movl	$1, %eax
	cmpl	$1999, %ecx
	ja	.L7
	movl	%r8d, %r8d
	movl	%edx, %edx
	imulq	$100, %r8, %r8
	imulq	$85, %rdx, %rdx
	cmpq	%r8, %rdx
	setnb	%al
.L7:
	ret
	.seh_endproc
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_imo
	.def	caelus_spark_verify_imo;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_imo
caelus_spark_verify_imo:
.LFB5:
	pushq	%rdi
	.seh_pushreg	%rdi
	pushq	%rsi
	.seh_pushreg	%rsi
	pushq	%rbx
	.seh_pushreg	%rbx
	.seh_endprologue
	xorl	%eax, %eax
	leal	-1000000(%rcx), %edx
	movl	%ecx, %r9d
	cmpl	$8999999, %edx
	ja	.L10
	movl	%ecx, %r8d
	movl	$3435973837, %edx
	movl	$3518437209, %eax
	imulq	$1125899907, %r8, %r11
	imulq	$274877907, %r8, %r10
	imulq	%r8, %rax
	shrq	$50, %r11
	movq	%r11, %rsi
	movl	%ecx, %r11d
	shrq	$38, %r10
	shrl	$5, %r11d
	shrq	$45, %rax
	imulq	$1374389535, %r8, %rcx
	imulq	$175921861, %r11, %r11
	imulq	%rdx, %r8
	shrq	$37, %rcx
	shrq	$39, %r11
	movq	%r11, %rbx
	movl	%esi, %r11d
	shrq	$35, %r8
	imulq	%rdx, %r11
	shrq	$35, %r11
	leal	(%r11,%r11,4), %edi
	addl	%edi, %edi
	subl	%edi, %esi
	movl	%esi, %r11d
	leal	0(,%rsi,8), %esi
	subl	%r11d, %esi
	movl	%ebx, %r11d
	imulq	%rdx, %r11
	shrq	$35, %r11
	leal	(%r11,%r11,4), %edi
	addl	%edi, %edi
	subl	%edi, %ebx
	leal	(%rbx,%rbx,2), %r11d
	leal	(%rsi,%r11,2), %ebx
	movl	%r10d, %r11d
	imulq	%rdx, %r11
	shrq	$35, %r11
	leal	(%r11,%r11,4), %r11d
	addl	%r11d, %r11d
	subl	%r11d, %r10d
	leal	(%rbx,%r10,4), %r11d
	movl	%eax, %r10d
	imulq	%rdx, %r10
	shrq	$35, %r10
	leal	(%r10,%r10,4), %r10d
	addl	%r10d, %r10d
	subl	%r10d, %eax
	leal	(%rax,%rax,4), %eax
	leal	(%r11,%rax), %r10d
	movl	%r8d, %eax
	movl	%r8d, %r11d
	imulq	%rdx, %rax
	shrq	$35, %rax
	leal	(%rax,%rax,4), %eax
	addl	%eax, %eax
	subl	%eax, %r11d
	leal	(%r10,%r11,2), %eax
	movl	%ecx, %r10d
	imulq	%rdx, %r10
	shrq	$35, %r10
	leal	(%r10,%r10,4), %r10d
	addl	%r10d, %r10d
	subl	%r10d, %ecx
	leal	(%rcx,%rcx,2), %ecx
	addl	%eax, %ecx
	imulq	%rcx, %rdx
	movq	%rcx, %rax
	shrq	$35, %rdx
	leal	(%rdx,%rdx,4), %ecx
	addl	%ecx, %ecx
	subl	%ecx, %eax
	leal	(%r8,%r8,4), %ecx
	movl	%eax, %edx
	addl	%ecx, %ecx
	movl	%r9d, %eax
	subl	%ecx, %eax
	cmpl	%eax, %edx
	sete	%al
.L10:
	popq	%rbx
	popq	%rsi
	popq	%rdi
	ret
	.seh_endproc
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_stcw_rest_hours
	.def	caelus_spark_verify_stcw_rest_hours;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_stcw_rest_hours
caelus_spark_verify_stcw_rest_hours:
.LFB6:
	.seh_endprologue
	movl	%edx, %eax
	cmpl	$99, %ecx
	seta	%dl
	cmpl	$769, %eax
	seta	%al
	testb	%al, %dl
	je	.L16
	subl	$1, %r9d
	cmpl	$1, %r9d
	ja	.L16
	cmpl	$59, %r8d
	seta	%al
	cmpl	%r8d, %ecx
	setnb	%dl
	andl	%edx, %eax
	ret
	.p2align 4,,10
	.p2align 3
.L16:
	xorl	%eax, %eax
	ret
	.seh_endproc
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_sanction_lock
	.def	caelus_spark_verify_sanction_lock;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_sanction_lock
caelus_spark_verify_sanction_lock:
.LFB7:
	.seh_endprologue
	orl	40(%rsp), %r9d
	orl	%r8d, %r9d
	orl	%edx, %r9d
	orl	%ecx, %r9d
	movl	48(%rsp), %ecx
	sete	%al
	cmpl	%ecx, 56(%rsp)
	setnb	%dl
	andl	%edx, %eax
	ret
	.seh_endproc
	.align 2
	.p2align 4
	.globl	caelus_spark_verify_weather_wave_limit
	.def	caelus_spark_verify_weather_wave_limit;	.scl	2;	.type	32;	.endef
	.seh_proc	caelus_spark_verify_weather_wave_limit
caelus_spark_verify_weather_wave_limit:
.LFB8:
	.seh_endprologue
	testl	%edx, %edx
	movl	%ecx, %r11d
	setne	%r10b
	testl	%r9d, %r9d
	setne	%cl
	xorl	%eax, %eax
	testb	%cl, %r10b
	je	.L18
	cmpl	%r11d, %edx
	setnb	%al
	cmpl	%r8d, %r9d
	setnb	%dl
	andl	%edx, %eax
.L18:
	ret
	.seh_endproc
	.globl	caelus_safety_gate_E
	.data
	.align 2
caelus_safety_gate_E:
	.space 2
	.ident	"GCC: (GNAT-FSF-builds) 16.1.0"
