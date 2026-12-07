import * as e from "three";
// src/Marker.js
var t = "rgba(243,241,234,", n = (e, t) => e + Math.random() * (t - e);
function r(t, n, r) {
	let i = document.createElement("canvas");
	i.width = t, i.height = n, r(i.getContext("2d"), t, n);
	let a = new e.CanvasTexture(i);
	return a.colorSpace = e.SRGBColorSpace, a.anisotropy = 4, a;
}
function i(e, r, i, a = 8, o = !1) {
	e.lineCap = "round", e.lineJoin = "round";
	for (let s = 0; s < a; s++) {
		e.strokeStyle = t + n(.25, .6) + ")", e.lineWidth = i * n(.35, 1), e.beginPath();
		let a = i * .25;
		r.forEach(([t, r], i) => i ? e.lineTo(t + n(-a, a), r + n(-a, a)) : e.moveTo(t + n(-a, a), r + n(-a, a))), o && e.closePath(), e.stroke();
	}
}
function a(e, t, a) {
	let o = a * 2.5, s = e + o * 2, c = t + o * 2, l = 1024 / Math.max(s, c), u = Math.max(64, Math.round(s * l)), d = Math.max(64, Math.round(c * l));
	return {
		tex: r(u, d, (r) => {
			let o = e / 2 * l, s = t / 2 * l, c = a * l, f = [], p = n(0, 6.28);
			for (let e = 0; e <= 160; e++) {
				let t = p + e / 160 * Math.PI * 2 * 1.12, n = 1 + .03 * Math.sin(t * 3 + p);
				f.push([u / 2 + Math.cos(t) * o * n, d / 2 + Math.sin(t) * s * n]);
			}
			i(r, f, c, 10);
		}),
		planeW: s,
		planeH: c
	};
}
function o() {
	return r(512, 512, (e, r) => {
		let i = r / 2, a = [
			[i, 470],
			[i + 150, 250],
			[i + 55, 250],
			[i + 55, 60],
			[i - 55, 60],
			[i - 55, 250],
			[i - 150, 250]
		], o = new Path2D();
		a.forEach(([e, t], n) => n ? o.lineTo(e, t) : o.moveTo(e, t)), o.closePath(), e.lineCap = "round", e.save(), e.clip(o);
		for (let r = 30; r < 560; r += n(11, 17)) {
			let a = n(48, 62), o = i - 190 + n(-20, 20), s = i + 190 + n(-20, 20);
			e.strokeStyle = t + n(.5, .85) + ")", e.lineWidth = n(5, 9), e.beginPath(), e.moveTo(o, r + a), e.quadraticCurveTo(i, r + n(-6, 6), s, r - a), e.stroke();
		}
		e.restore();
		let s = a.map((e, t) => [e, a[(t + 1) % a.length]]);
		for (let r = 0; r < 4; r++) for (let [[r, i], [a, o]] of s) {
			let s = a - r, c = o - i, l = Math.hypot(s, c), u = s / l, d = c / l, f = n(-4, 14), p = n(-4, 14), m = r - u * f + n(-4, 4), h = i - d * f + n(-4, 4), g = a + u * p + n(-4, 4), _ = o + d * p + n(-4, 4), v = n(-6, 6);
			e.strokeStyle = t + n(.6, .95) + ")", e.lineWidth = n(8, 14), e.beginPath(), e.moveTo(m, h), e.quadraticCurveTo((m + g) / 2 - d * v, (h + _) / 2 + u * v, g, _), e.stroke();
		}
	});
}
function s() {
	let t = new e.PlaneGeometry(.34, .34);
	return t.translate(0, .17 - 42 / 512 * .34, 0), new e.Mesh(t, new e.MeshBasicMaterial({
		map: o(),
		transparent: !0,
		depthWrite: !1,
		side: e.DoubleSide
	}));
}
var c = class extends e.Group {
	constructor({ mode: t = "down", radius: n = .25, width: r, height: i, arrowHeight: a = .3, gap: o = .05, line: c = .014, pad: l = .04 } = {}) {
		super(), this.arrowHeight = a, this.gap = o, this.line = c, this.pad = l, this.topY = 0, this.ring = new e.Mesh(new e.PlaneGeometry(1, 1), new e.MeshBasicMaterial({
			transparent: !0,
			depthWrite: !1,
			side: e.DoubleSide
		})), this.add(this.ring), this.arrowPivot = new e.Group(), this.arrow = s(), this.arrowPivot.add(this.arrow), this.add(this.arrowPivot), this.t = Math.random() * 10, this.mode = t, this.setSize(r ?? n * 2, i ?? n * 2);
	}
	setSize(t, n) {
		this.size = {
			w: t,
			h: n
		};
		let { tex: r, planeW: i, planeH: o } = a(t, n, this.line);
		return this.ring.material.map?.dispose(), this.ring.material.map = r, this.ring.material.needsUpdate = !0, this.ring.geometry.dispose(), this.ring.geometry = new e.PlaneGeometry(i, o), this;
	}
	setMode(e) {
		return this.mode = e, this;
	}
	fitTo(t, { mode: n = this.mode, pad: r = this.pad, lay: i = "flat" } = {}) {
		let a = t.isBox3 ? t.clone() : new e.Box3().setFromObject(t), o = a.getSize(new e.Vector3()), s = a.getCenter(new e.Vector3()), c = Math.max(o.x, o.z);
		if (this.mode = n, this.parent && this.parent.worldToLocal(s), this.flat = n === "down" || i !== "upright", n === "down") this.position.set(s.x, s.y - o.y / 2, s.z), this.ringY = .003, this.topY = o.y, this.setSize(o.x + r * 2, o.z + r * 2);
		else if (this.flat) {
			this.position.copy(s), this.ringY = -o.y / 2 + .004, this.topY = o.y / 2;
			let e = .14;
			this.setSize(Math.max(o.x + r * 2, e), Math.max(o.z + r * 2, e));
		} else this.position.copy(s), this.ringY = 0, this.topY = 0, this.setSize(c + r * 2, o.y + r * 2);
		return this;
	}
	update(t, n) {
		this.t += t;
		let r = new e.Vector3();
		n && (n.getWorldPosition(r), this.worldToLocal(r)), this.arrow.rotation.y = this.t * 2.2;
		let i = Math.abs(Math.sin(this.t * 3)) * .05, a;
		a = this.mode === "down" ? Math.max(this.arrowHeight, this.topY + this.gap) : this.flat ? this.topY + this.gap : this.size.h / 2 + this.gap, this.arrowPivot.position.set(0, a + i, 0), this.mode === "down" || this.flat ? (this.ring.rotation.set(-Math.PI / 2, 0, 0), this.ring.position.set(0, this.ringY ?? .003, 0)) : (this.ring.position.set(0, 0, 0), this.ring.rotation.set(0, n ? Math.atan2(r.x, r.z) : 0, 0));
		let o = 1 + Math.sin(this.t * 2) * .025;
		this.ring.scale.set(o, o, 1);
	}
};
export { c as Marker };
