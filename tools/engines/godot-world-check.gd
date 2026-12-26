extends SceneTree
# Every folder in the project with an info.json that has parts: does each part turn about the axis and pivot that info.json says?
func find(n, t):
	if n.is_class(t): return n
	for c in n.get_children():
		var f = find(c, t)
		if f: return f
	return null
func place(scene, sk, name):
	if sk and sk.find_bone(name) >= 0: return sk.global_transform * sk.get_bone_global_pose(sk.find_bone(name))
	var n = scene.find_child(name, true, false)
	return n.global_transform if n else null
func _init(): run()
func run():
	for who in DirAccess.get_directories_at("res://"):
		if not FileAccess.file_exists("res://%s/info.json" % who): continue
		var info = JSON.parse_string(FileAccess.get_file_as_string("res://%s/info.json" % who))
		var c = load("res://%s/%s" % [who, info.file]).instantiate(); root.add_child(c)
		await process_frame
		var ap = find(c, "AnimationPlayer"); var sk = find(c, "Skeleton3D"); var names = []
		if ap: for a in ap.get_animation_list(): names.append("%s %.2fs loop=%d" % [a, ap.get_animation(a).length, ap.get_animation(a).loop_mode])
		print("TRY ", who, " bones=", sk.get_bone_count() if sk else 0, " ", names)
		for p in info.get("parts", []):
			var clip = null
			for a in ap.get_animation_list(): if a.contains(p.clip): clip = a
			ap.play(clip); ap.seek(0, true); await process_frame
			var a = place(c, sk, p.name)
			ap.seek(ap.get_animation(clip).length * .07 if p.does == "rolls" else ap.get_animation(clip).length * .4, true); await process_frame
			var b = place(c, sk, p.name)
			if a == null or b == null: print("  MISSING ", p.name); continue
			var q = (a.basis.orthonormalized().inverse() * b.basis.orthonormalized()).get_rotation_quaternion()
			var axis = q.get_axis().snapped(Vector3(.01, .01, .01)); var want = {"X": Vector3.RIGHT, "Y": Vector3.UP, "Z": Vector3.BACK}[p.axis]
			var pivot = Vector3(p.pivot[0], p.pivot[1], p.pivot[2])
			if info.engine == "unity": pivot.x = -pivot.x
			if info.engine == "unreal": pivot = Vector3(p.pivot[0], p.pivot[2], -p.pivot[1]) / 100
			print("  ", "ok   " if abs(axis.dot(want)) > .999 and a.origin.distance_to(pivot) < .002 else "WRONG", " ", p.name, " axis ", axis, " turned ", snapped(rad_to_deg(q.get_angle()), .1), " pivot off by ", snapped(a.origin.distance_to(pivot) * 1000, .1), " mm")
		c.queue_free()
	quit()
